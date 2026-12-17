import {
  type DbClient,
  and,
  db as defaultDb,
  eq,
  inArray,
} from '@op/db/client';
import { processPseudonyms, users } from '@op/db/schema';

import {
  type AuthorProfileUsers,
  type AuthorPseudonymIndex,
  EMPTY_PSEUDONYMS,
  firstAuthor,
} from './proposalAuthor';

type AuthorWithMembers = { profileUsers?: AuthorProfileUsers };

export async function getProcessPseudonymIndex({
  instanceProfileId,
  authors,
  db = defaultDb,
}: {
  instanceProfileId: string | null | undefined;
  authors: Array<AuthorWithMembers | AuthorWithMembers[] | null | undefined>;
  db?: DbClient;
}): Promise<AuthorPseudonymIndex> {
  const authUserIds = [
    ...new Set(
      authors.flatMap(
        (author) =>
          firstAuthor(author)?.profileUsers?.map(
            (member) => member.authUserId,
          ) ?? [],
      ),
    ),
  ];
  if (!instanceProfileId || authUserIds.length === 0) {
    return EMPTY_PSEUDONYMS;
  }

  const rows = await db.query.processPseudonyms.findMany({
    where: {
      profileId: instanceProfileId,
      authUserId: { in: authUserIds },
      isAnonymous: true,
    },
    columns: { authUserId: true, number: true },
  });

  return new Map(rows.map((row) => [row.authUserId, row.number]));
}

export async function getProcessPseudonymsByProfileId({
  instanceProfileId,
  profileIds,
  db = defaultDb,
}: {
  instanceProfileId: string;
  profileIds: string[];
  db?: DbClient;
}): Promise<ReadonlyMap<string, number>> {
  const uniqueProfileIds = [...new Set(profileIds)];
  if (uniqueProfileIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({ profileId: users.profileId, number: processPseudonyms.number })
    .from(processPseudonyms)
    .innerJoin(users, eq(users.authUserId, processPseudonyms.authUserId))
    .where(
      and(
        eq(processPseudonyms.profileId, instanceProfileId),
        eq(processPseudonyms.isAnonymous, true),
        inArray(users.profileId, uniqueProfileIds),
      ),
    );

  const numbers = new Map<string, number>();
  for (const row of rows) {
    if (row.profileId) {
      numbers.set(row.profileId, row.number);
    }
  }
  return numbers;
}
