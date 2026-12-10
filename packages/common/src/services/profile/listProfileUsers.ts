import { and, db, eq, gt, inArray, lt, or, sql } from '@op/db/client';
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
import type {
  ProfileUserQueryResult,
  ProfileUserWithRelations,
} from './getProfileUserWithRelations';
import {
  type MemberWithPseudonym,
  applyMemberPseudonyms,
  isNotPseudonymousMember,
} from './memberPseudonyms';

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
}): Promise<Paginated<MemberWithPseudonym>> => {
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

          const matchesIdentity = or(
            emailMatch,
            // Check profileUsers.name directly (for users without a linked profile)
            sql`${profileUsers.name} ILIKE ${ilikePattern}`,
            // Check via users → profiles join for users with a full profile
            sql`${profileUsers.authUserId} IN (
              SELECT u.auth_user_id FROM ${users} u
              INNER JOIN ${profiles} p ON p.id = u.profile_id
              WHERE p.name ILIKE ${ilikePattern} OR ${query} <% p.name
            )`,
          );
          return and(isNotPseudonymousMember(), matchesIdentity);
        })()
      : undefined;

  // Build cursor condition for pagination
  type ProfileUserCursor = { id: string };
  const decodedCursor = cursor
    ? decodeCursor<ProfileUserCursor>(cursor)
    : undefined;

  const compareFn = dir === 'asc' ? gt : lt;
  const compareOp = dir === 'asc' ? sql`>` : sql`<`;

  const buildCursorCondition = () => {
    if (!decodedCursor?.id) {
      return undefined;
    }
    const cursorColumn = (column: 'name' | 'email') =>
      sql`(SELECT pu.${sql.raw(column)} FROM "profile_users" pu WHERE pu.id = ${decodedCursor.id})`;

    if (orderBy === 'email') {
      return compareFn(profileUsers.email, cursorColumn('email'));
    }

    if (orderBy === 'name') {
      return sql`(${profileUsers.name}, ${profileUsers.email}) ${compareOp} (${cursorColumn('name')}, ${cursorColumn('email')})`;
    }

    return sql`(${buildRoleNameSubquery(profileUsers.id)}, ${profileUsers.email}) ${compareOp} (${buildRoleNameSubquery(decodedCursor.id)}, ${cursorColumn('email')})`;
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
        // Add email as secondary sort for consistent cursor pagination
        return [orderFn(roleNameSubquery), orderFn(table.email)];
      }

      if (orderBy === 'email') {
        return [orderFn(table.email)];
      }

      // Default to name, with email as secondary for consistent ordering
      return [orderFn(table.name), orderFn(table.email)];
    },
    limit: limit + 1,
  });

  // Check if there are more results
  const hasMore = profileUserResults.length > limit;
  const resultItems = profileUserResults.slice(0, limit);

  // Transform results
  const members: ProfileUserWithRelations[] = resultItems.map((result) => {
    const { serviceUser, roles, ...baseProfileUser } =
      result as ProfileUserQueryResult;
    const userProfile = serviceUser?.profile;

    return {
      ...baseProfileUser,
      name: userProfile?.name || baseProfileUser.name,
      about: userProfile?.bio || baseProfileUser.about,
      profile: userProfile ?? null,
      roles: roles.map((roleJunction) => roleJunction.accessRole),
    };
  });

  const items = await applyMemberPseudonyms(members);

  const lastResult = resultItems[resultItems.length - 1];
  const buildNextCursor = (): string | null =>
    hasMore && lastResult
      ? encodeCursor<ProfileUserCursor>({ id: lastResult.id })
      : null;

  const nextCursor = buildNextCursor();

  return {
    items,
    next: nextCursor,
  };
};
