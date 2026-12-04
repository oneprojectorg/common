import {
  type SQLWrapper,
  and,
  db,
  eq,
  gt,
  inArray,
  lt,
  or,
  sql,
} from '@op/db/client';
import {
  profileUserToAccessRoles,
  profileUsers,
  profiles,
  users,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import {
  type SortDir,
  decodeCursor,
  encodeCursor,
  excludeGlobalUsers,
} from '../../utils/db';
import { type Paginated } from '../../utils/pagination';
import { assertProfile, assertProfileAdmin } from '../assert';
import {
  type ProfileUserQueryResult,
  type ProfileUserWithRelations,
  toProfileUserWithRelations,
} from './getProfileUserWithRelations';

export type ProfileUserOrderBy = 'name' | 'email' | 'role';

/**
 * Builds a subquery to get the first role name (alphabetically) for a profile user.
 * Used for both ORDER BY and cursor conditions to ensure consistency.
 * Returns empty string if user has no roles (via COALESCE) to match JS cursor encoding.
 */
const buildRoleNameSubquery = (profileUserIdColumn: unknown) => sql`COALESCE((
  SELECT ar.name
  FROM "profileUser_to_access_roles" pur
  INNER JOIN "access_roles" ar ON ar.id = pur.access_role_id
  WHERE pur.profile_user_id = ${profileUserIdColumn}
  ORDER BY ar.name
  LIMIT 1
), '')`;

/**
 * List all members of a profile with cursor-based pagination
 */
export const listProfileUsers = async ({
  profileId,
  user,
  orderBy = 'name',
  dir = 'asc',
  query,
  roleId,
  cursor,
  limit = 25,
}: {
  profileId: string;
  user: User;
  orderBy?: ProfileUserOrderBy;
  dir?: SortDir;
  query?: string;
  roleId?: string;
  cursor?: string | null;
  limit?: number;
}): Promise<Paginated<ProfileUserWithRelations>> => {
  // Check existence before access so a nonexistent profile is a 404
  // regardless of the caller's permissions.
  await assertProfile(profileId);
  await assertProfileAdmin({ user, profileId });

  // Build where clause with optional search filter (minimum 2 characters)
  // Uses ILIKE for substring matching and trigram word_similarity for fuzzy matching
  // The <% operator uses GIN trigram indexes for efficient fuzzy searching
  const searchFilter =
    query && query.length >= 2
      ? (() => {
          const ilikePattern = `%${query}%`;

          // Email: ILIKE for substring + trigram for typo tolerance
          const emailMatch = sql`(
            ${profileUsers.email} ILIKE ${ilikePattern}
            OR ${query} <% ${profileUsers.email}
          )`;

          return or(
            emailMatch,
            // Check profileUsers.name directly (for users without a linked profile)
            sql`${profileUsers.name} ILIKE ${ilikePattern}`,
            // Check via users → profiles join for users with a full profile.
            // Never for an anonymous row: matching the account's real name
            // would link the pseudonym back to the person.
            sql`(${profileUsers.isAnonymous} IS NOT TRUE AND ${profileUsers.authUserId} IN (
              SELECT u.auth_user_id FROM ${users} u
              INNER JOIN ${profiles} p ON p.id = u.profile_id
              WHERE p.name ILIKE ${ilikePattern} OR ${query} <% p.name
            ))`,
          );
        })()
      : undefined;

  // Build cursor condition for pagination
  // The cursor must match the ORDER BY columns for correct pagination. An
  // anonymous row's email is NULL (and a row's name can be), so the cursor
  // carries exact values, null included — a bare `email > cursor` is NULL for
  // such a row and silently drops it from every page after the first. The id
  // breaks ties because neither names nor emails are unique or required.
  type ProfileUserCursor = {
    value: string | null;
    email?: string | null;
    id?: string;
  };
  const decodedCursor = cursor
    ? decodeCursor<ProfileUserCursor>(cursor)
    : undefined;

  const compareFn = dir === 'asc' ? gt : lt;

  // "Comes strictly after v" and "ties with v" for a nullable key, matching
  // Postgres's default ordering (asc puts NULLs last, desc puts them first).
  const afterKey = (col: SQLWrapper, value: string | null) => {
    if (dir === 'asc') {
      return value === null
        ? sql`false`
        : sql`(${col} > ${value} OR ${col} IS NULL)`;
    }
    return value === null ? sql`${col} IS NOT NULL` : sql`${col} < ${value}`;
  };
  const sameKey = (col: SQLWrapper, value: string | null) =>
    value === null ? sql`${col} IS NULL` : sql`${col} = ${value}`;

  const buildCursorCondition = () => {
    if (!decodedCursor || !decodedCursor.id) {
      return undefined;
    }
    const idAfter = compareFn(profileUsers.id, decodedCursor.id);
    const emailThenId = or(
      afterKey(profileUsers.email, decodedCursor.email ?? null),
      and(sameKey(profileUsers.email, decodedCursor.email ?? null), idAfter),
    );

    if (orderBy === 'email') {
      return or(
        afterKey(profileUsers.email, decodedCursor.value),
        and(sameKey(profileUsers.email, decodedCursor.value), idAfter),
      );
    }

    if (orderBy === 'name') {
      return or(
        afterKey(profileUsers.name, decodedCursor.value),
        and(sameKey(profileUsers.name, decodedCursor.value), emailThenId),
      );
    }

    // orderBy === 'role' — the COALESCEd subquery never yields NULL, so a
    // plain comparison is safe.
    const roleSubquery = buildRoleNameSubquery(profileUsers.id);
    const compareOp = dir === 'asc' ? sql`>` : sql`<`;
    return sql`(
      ${roleSubquery} ${compareOp} ${decodedCursor.value ?? ''}
      OR (${roleSubquery} = ${decodedCursor.value ?? ''} AND (${emailThenId}))
    )`;
  };

  const cursorCondition = buildCursorCondition();

  // Optional role filter: only members holding the given role via the
  // profileUser -> access role junction. Purely additive so it composes with
  // the search and cursor conditions without touching the keyset logic.
  const roleFilter = roleId
    ? inArray(
        profileUsers.id,
        db
          .select({ profileUserId: profileUserToAccessRoles.profileUserId })
          .from(profileUserToAccessRoles)
          .where(eq(profileUserToAccessRoles.accessRoleId, roleId)),
      )
    : undefined;

  // Combine all conditions
  const baseCondition = and(
    eq(profileUsers.profileId, profileId),
    excludeGlobalUsers(profileUsers.authUserId),
  );
  const conditions = [
    baseCondition,
    searchFilter,
    roleFilter,
    cursorCondition,
  ].filter(Boolean);
  const whereClause =
    conditions.length > 1 ? and(...conditions) : baseCondition;

  // Fetch profile users with their roles and user profiles
  // Request one extra to check if there are more results
  const profileUserResults = await db._query.profileUsers.findMany({
    where: whereClause,
    with: {
      roles: {
        with: {
          accessRole: true,
        },
      },
      serviceUser: {
        with: {
          profile: {
            with: {
              avatarImage: true,
            },
          },
        },
      },
    },
    orderBy: (table, { asc, desc }) => {
      const orderFn = dir === 'desc' ? desc : asc;

      if (orderBy === 'role') {
        // Use shared subquery helper for consistency with cursor condition
        const roleNameSubquery = buildRoleNameSubquery(table.id);
        return [
          orderFn(roleNameSubquery),
          orderFn(table.email),
          orderFn(table.id),
        ];
      }

      if (orderBy === 'email') {
        return [orderFn(table.email), orderFn(table.id)];
      }

      // Default to name, with email then id so the order is total and the
      // keyset cursor can resume exactly.
      return [orderFn(table.name), orderFn(table.email), orderFn(table.id)];
    },
    limit: limit + 1,
  });

  // Check if there are more results
  const hasMore = profileUserResults.length > limit;
  const resultItems = profileUserResults.slice(0, limit);

  // Transform results
  const items: ProfileUserWithRelations[] = resultItems.map((result) =>
    toProfileUserWithRelations(result as ProfileUserQueryResult),
  );

  const lastResult = resultItems[resultItems.length - 1];
  const buildNextCursor = (): string | null => {
    if (!hasMore || !lastResult) {
      return null;
    }

    if (orderBy === 'email') {
      return encodeCursor<ProfileUserCursor>({
        value: lastResult.email ?? null,
        id: lastResult.id,
      });
    }

    if (orderBy === 'name') {
      return encodeCursor<ProfileUserCursor>({
        value: lastResult.name ?? null,
        email: lastResult.email ?? null,
        id: lastResult.id,
      });
    }

    // orderBy === 'role' - get first role name alphabetically (matching the ORDER BY subquery)
    // Use simple string comparison to match PostgreSQL's default collation
    const sortedRoles = [...lastResult.roles].sort((a, b) => {
      const nameA = a.accessRole.name;
      const nameB = b.accessRole.name;
      if (nameA < nameB) {
        return -1;
      }
      if (nameA > nameB) {
        return 1;
      }
      return 0;
    });
    const firstRoleName = sortedRoles[0]?.accessRole.name ?? '';
    return encodeCursor<ProfileUserCursor>({
      value: firstRoleName,
      email: lastResult.email ?? null,
      id: lastResult.id,
    });
  };

  const nextCursor = buildNextCursor();

  return {
    items,
    next: nextCursor,
  };
};
