import { type DbClient, db as defaultDb } from '@op/db/client';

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
