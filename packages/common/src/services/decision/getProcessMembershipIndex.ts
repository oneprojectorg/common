import { type DbClient, db as defaultDb } from '@op/db/client';

import {
  type AuthorProfileUsers,
  EMPTY_MEMBERSHIPS,
  type ProcessMembership,
  type ProcessMembershipIndex,
} from './proposalAuthor';

/**
 * Batch-fetches the per-process membership rows for a page of authors. One
 * query per read, however many proposals the page holds. An instance without
 * its own profile has no memberships, so the index comes back empty.
 */
export async function getProcessMembershipIndex({
  instanceProfileId,
  authors,
  db = defaultDb,
}: {
  instanceProfileId: string | null | undefined;
  authors: Array<{ profileUsers?: AuthorProfileUsers } | null | undefined>;
  db?: DbClient;
}): Promise<ProcessMembershipIndex> {
  const authUserIds = [
    ...new Set(
      authors.flatMap(
        (author) =>
          author?.profileUsers?.map((member) => member.authUserId) ?? [],
      ),
    ),
  ];
  if (!instanceProfileId || authUserIds.length === 0) {
    return EMPTY_MEMBERSHIPS;
  }

  const rows = await db.query.profileUsers.findMany({
    where: {
      profileId: instanceProfileId,
      authUserId: { in: authUserIds },
    },
    columns: { authUserId: true, isAnonymous: true, name: true },
  });

  // A member can hold several rows on one profile (creator, invite, the
  // visibility row). The anonymous row carries the choice and the pseudonym,
  // so it wins over a named sibling.
  const index = new Map<string, ProcessMembership>();
  for (const row of rows) {
    const current = index.get(row.authUserId);
    if (!current || (row.isAnonymous && !current.isAnonymous)) {
      index.set(row.authUserId, row);
    }
  }
  return index;
}
