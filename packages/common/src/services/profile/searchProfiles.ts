import { aliasedTable, db, eq, getTableColumns, sql } from '@op/db/client';
import {
  EntityType,
  objectsInStorage,
  organizations,
  profiles,
  users,
} from '@op/db/schema';

import { prefixWebsearchQuery } from '../../utils/db';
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
  // The router's network tier gate is the authorization boundary for search.

  // Search has no access check, so phase names would leak across decisions.
  const searchableTypes = types.filter((type) => type !== EntityType.PHASE);

  if (query.length < 2) {
    return [];
  }

  const searchQueries = db.$with('search_queries').as(
    db
      .select({
        englishQuery: prefixWebsearchQuery({ config: 'english', query }).as(
          'english_query',
        ),
        simpleQuery: prefixWebsearchQuery({ config: 'simple', query }).as(
          'simple_query',
        ),
      })
      .from(sql`(SELECT 1) as dummy`),
  );

  const avatarObjectsInStorage = aliasedTable(
    objectsInStorage,
    'avatarObjectsInStorage',
  );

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
      // Email is carried in the results for the invite flows, but it is not a
      // search predicate: matching on it would let any network member
      // enumerate the directory by substring.
      .where(
        sql`(${profiles.search} @@ ${searchQueries.englishQuery} OR ${profiles.search} @@ ${searchQueries.simpleQuery}) AND ${eq(profiles.type, type)}${type === EntityType.INDIVIDUAL ? sql` AND ${users.email} IS NOT NULL` : sql``}`,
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
