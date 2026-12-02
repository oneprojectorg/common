import { aliasedTable, db, eq, getTableColumns, sql } from '@op/db/client';
import { objectsInStorage, organizations, profiles } from '@op/db/schema';

import { prefixWebsearchQuery } from '../../utils/db';
import { PAGE_LIMIT } from '../../utils/pagination';

export const searchOrganizations = async ({
  query = '',
  limit = PAGE_LIMIT.sm,
}: {
  query?: string;
  limit?: number;
}) => {
  // TODO: assert authorization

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

  const results = await db
    .with(searchQueries)
    .select({
      ...getTableColumns(organizations),
      profile: {
        ...getTableColumns(profiles),
        //@ts-ignore
        avatarImage: avatarObjectsInStorage,
      },
      rank: sql`ts_rank(${profiles.search}, ${searchQueries.englishQuery}) + ts_rank(${profiles.search}, ${searchQueries.simpleQuery})`.as(
        'rank',
      ),
    })
    .from(organizations)
    .crossJoin(searchQueries)
    .leftJoin(profiles, eq(organizations.profileId, profiles.id))
    .leftJoin(
      avatarObjectsInStorage,
      eq(avatarObjectsInStorage.id, profiles.avatarImageId),
    )
    .where(
      sql`${profiles.search} @@ ${searchQueries.englishQuery} OR ${profiles.search} @@ ${searchQueries.simpleQuery}`,
    )
    .limit(limit)
    .orderBy(sql`rank DESC`);

  return results;
};
