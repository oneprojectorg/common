import { type SQL, and, db, eq, inArray, or, sql } from '@op/db/client';
import {
  profileUserToAccessRoles,
  profileUsers,
  profiles,
  users,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { z } from 'zod';

import {
  type SortDir,
  decodeCursor,
  encodeCursor,
  excludeGlobalUsers,
} from '../../utils/db';
import { CommonError } from '../../utils/error';
import { type Paginated } from '../../utils/pagination';
import { assertProfile, assertProfileAdmin } from '../assert';
import type { ProfileUserWithRelations } from './getProfileUserWithRelations';
import {
  type MemberWithPseudonym,
  applyMemberPseudonyms,
  isNotPseudonymousMember,
} from './memberPseudonyms';

export type ProfileUserOrderBy = 'name' | 'email' | 'role';

const profileUserCursorSchema = z.object({
  id: z.uuid(),
  key: z.array(z.string()).max(2),
});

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

  type ProfileUsersTable = typeof profileUsers;

  // Build where clause with optional search filter (minimum 2 characters)
  // Uses ILIKE for substring matching and trigram word_similarity for fuzzy matching
  // The <% operator uses GIN trigram indexes for efficient fuzzy searching
  const searchFilter = (t: ProfileUsersTable) => {
    if (!query || query.length < 2) {
      return undefined;
    }
    const ilikePattern = `%${query}%`;

    // Email: ILIKE for substring + trigram for typo tolerance
    const emailMatch = sql`(
      ${t.email} ILIKE ${ilikePattern}
      OR ${query} <% ${t.email}
    )`;

    const matchesIdentity = or(
      emailMatch,
      // Check profileUsers.name directly (for users without a linked profile)
      sql`${t.name} ILIKE ${ilikePattern}`,
      // Check via users → profiles join for users with a full profile
      sql`${t.authUserId} IN (
        SELECT u.auth_user_id FROM ${users} u
        INNER JOIN ${profiles} p ON p.id = u.profile_id
        WHERE p.name ILIKE ${ilikePattern} OR ${query} <% p.name
      )`,
    );
    return and(isNotPseudonymousMember(t), matchesIdentity);
  };

  // Build cursor condition for pagination
  type ProfileUserCursor = z.infer<typeof profileUserCursorSchema>;
  const parsedCursor = cursor
    ? profileUserCursorSchema.safeParse(decodeCursor<unknown>(cursor))
    : undefined;
  if (parsedCursor && !parsedCursor.success) {
    throw new CommonError('Invalid cursor');
  }
  const decodedCursor = parsedCursor?.data;

  const compareOp = dir === 'asc' ? sql`>` : sql`<`;

  // A pseudonymous member sorts by what the list shows for them, so neither
  // the order nor the cursor carries their real name or email.
  const shown = (t: ProfileUsersTable, column: unknown) =>
    sql`CASE WHEN ${isNotPseudonymousMember(t)} THEN COALESCE(${column}, '') ELSE '' END`;

  const sortValues = (t: ProfileUsersTable): SQL[] => {
    if (orderBy === 'email') {
      return [shown(t, t.email)];
    }
    if (orderBy === 'role') {
      return [buildRoleNameSubquery(t.id), shown(t, t.email)];
    }
    return [shown(t, t.name), shown(t, t.email)];
  };

  if (
    decodedCursor &&
    decodedCursor.key.length !== sortValues(profileUsers).length
  ) {
    throw new CommonError('Invalid cursor');
  }

  const cursorCondition = (t: ProfileUsersTable) => {
    if (!decodedCursor) {
      return undefined;
    }
    const rowKey = [...sortValues(t), sql`${t.id}`];
    const cursorKey = [
      ...decodedCursor.key.map((value) => sql`${value}`),
      sql`${decodedCursor.id}::uuid`,
    ];
    return sql`(${sql.join(rowKey, sql`, `)}) ${compareOp} (${sql.join(cursorKey, sql`, `)})`;
  };

  // Optional role filter: only members holding the given role via the
  // profileUser -> access role junction. Purely additive so it composes with
  // the search and cursor conditions without touching the keyset logic.
  const roleFilter = (t: ProfileUsersTable) =>
    roleId
      ? inArray(
          t.id,
          db
            .select({ profileUserId: profileUserToAccessRoles.profileUserId })
            .from(profileUserToAccessRoles)
            .where(eq(profileUserToAccessRoles.accessRoleId, roleId)),
        )
      : undefined;

  const whereClause = (t: ProfileUsersTable): SQL =>
    and(
      eq(t.profileId, profileId),
      excludeGlobalUsers(t.authUserId),
      searchFilter(t),
      roleFilter(t),
      cursorCondition(t),
    ) ?? eq(t.profileId, profileId);

  // Fetch profile users with their roles and user profiles
  // Request one extra to check if there are more results
  const profileUserResults = await db.query.profileUsers.findMany({
    where: { RAW: (t) => whereClause(t) },
    with: {
      roles: { with: { accessRole: true } },
      serviceUser: {
        with: { profile: { with: { avatarImage: true } } },
      },
    },
    extras: {
      sortKey: (t, { sql: rawSql }) =>
        rawSql<string[]>`ARRAY[${sql.join(sortValues(t), sql`, `)}]::text[]`.as(
          'sort_key',
        ),
    },
    orderBy: (t, { asc, desc }) => {
      const orderFn = dir === 'desc' ? desc : asc;
      return [...sortValues(t), sql`${t.id}`].map((value) => orderFn(value));
    },
    limit: limit + 1,
  });

  // Check if there are more results
  const hasMore = profileUserResults.length > limit;
  const resultItems = profileUserResults.slice(0, limit);

  // Transform results
  const members: ProfileUserWithRelations[] = resultItems.map(
    ({ sortKey: _sortKey, ...result }) => {
      const { serviceUser, roles, ...baseProfileUser } = result;
      const userProfile = serviceUser?.profile;

      return {
        ...baseProfileUser,
        name: userProfile?.name || baseProfileUser.name,
        about: userProfile?.bio || baseProfileUser.about,
        profile: userProfile ?? null,
        roles: roles.map((roleJunction) => roleJunction.accessRole),
      };
    },
  );

  const items = await applyMemberPseudonyms(members);

  const lastResult = resultItems[resultItems.length - 1];
  const buildNextCursor = (): string | null =>
    hasMore && lastResult
      ? encodeCursor<ProfileUserCursor>({
          id: lastResult.id,
          key: lastResult.sortKey,
        })
      : null;

  const nextCursor = buildNextCursor();

  return {
    items,
    next: nextCursor,
  };
};
