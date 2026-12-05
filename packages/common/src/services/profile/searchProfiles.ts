import { aliasedTable, db, eq, getTableColumns, sql } from '@op/db/client';
import {
  EntityType,
  authUsers,
  objectsInStorage,
  organizations,
  profiles,
  users,
} from '@op/db/schema';

import { PAGE_LIMIT } from '../../utils/pagination';

export const searchProfiles = async ({
  query = '',
  limit = PAGE_LIMIT.sm,
  types,
}: {
  query?: string;
  limit?: number;
  types?: EntityType[];
}) => {
  if (!types) {
    return [];
  }
  // TODO: assert authorization

  // Search has no access check, so phase names would leak across decisions.
  const searchableTypes = types.filter((type) => type !== EntityType.PHASE);

  if (query.length < 2) {
    return [];
  }

  const searchQueries = db.$with('search_queries').as(
    db
      .select({
        englishQuery:
          // concatenating to support prefix matches
          sql`to_tsquery('english', (websearch_to_tsquery('english', ${query})::text || ':*'))`.as(
            'english_query',
          ),
        simpleQuery:
          // concatenating to support prefix matches
          sql`to_tsquery('simple', (websearch_to_tsquery('english', ${query})::text || ':*'))`.as(
            'simple_query',
          ),
      })
      .from(sql`(SELECT 1) as dummy`),
  );

  const avatarObjectsInStorage = aliasedTable(
    objectsInStorage,
    'avatarObjectsInStorage',
  );

  // auth.users and public.users share the SQL name "users", so the auth table
  // needs its own alias inside this query.
  const authAccounts = aliasedTable(authUsers, 'authAccounts');

  const searchByType = async (type: EntityType) =>
    await db
      .with(searchQueries)
      .select({
        ...getTableColumns(profiles),
        //@ts-ignore
        avatarImage: avatarObjectsInStorage,
        organization: {
          ...getTableColumns(organizations),
        },
        user: {
          ...getTableColumns(users),
        },
        rank: sql`ts_rank(${profiles.search}, ${searchQueries.englishQuery}) + ts_rank(${profiles.search}, ${searchQueries.simpleQuery})`.as(
          'rank',
        ),
      })
      .from(profiles)
      .crossJoin(searchQueries)
      .leftJoin(
        avatarObjectsInStorage,
        eq(avatarObjectsInStorage.id, profiles.avatarImageId),
      )
      .leftJoin(organizations, eq(organizations.profileId, profiles.id))
      .leftJoin(users, eq(users.profileId, profiles.id))
      .leftJoin(authAccounts, eq(authAccounts.id, users.authUserId))
      .where(
        // `IS NOT TRUE`: search has no access check, and an unclaimed
        // visitor's placeholder profile must not surface by name or email.
        // Anonymity inside a process is per membership row and does not hide
        // a claimed account's profile. Org profiles left-join to NULL, which
        // must pass.
        sql`(${profiles.search} @@ ${searchQueries.englishQuery} OR ${profiles.search} @@ ${searchQueries.simpleQuery} OR ${users.email} ILIKE ${'%' + query + '%'}) AND ${eq(profiles.type, type)} AND ${authAccounts.isAnonymous} IS NOT TRUE${type === EntityType.INDIVIDUAL ? sql` AND ${users.email} IS NOT NULL` : sql``}`,
      )
      .limit(limit)
      .orderBy(sql`rank DESC`);

  return await Promise.all(
    searchableTypes.map(async (type) => ({
      type,
      results: await searchByType(type),
    })),
  );
};
