import { type DbClient, db as defaultDb } from '@op/db/client';

import {
  type AuthorProfileUsers,
  type AuthorPseudonymIndex,
  EMPTY_PSEUDONYMS,
  firstAuthor,
} from './proposalAuthor';
import { getScopePseudonymsByAuthUser } from './pseudonymLookup';

type AuthorWithMembers = { profileUsers?: AuthorProfileUsers };

export async function getProcessPseudonymIndex({
  instanceProfileId,
  authors,
  viewerAuthUserId,
  db = defaultDb,
}: {
  instanceProfileId: string | null | undefined;
  viewerAuthUserId?: string | null;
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

  const numbers = await getScopePseudonymsByAuthUser({
    scopeProfileId: instanceProfileId,
    authUserIds,
    db,
  });

  return Object.assign(numbers, {
    instanceProfileId,
    viewerAuthUserId: viewerAuthUserId ?? null,
  });
}
