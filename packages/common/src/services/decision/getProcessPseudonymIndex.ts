import {
  type DbClient,
  and,
  db as defaultDb,
  eq,
  inArray,
} from '@op/db/client';
import {
  processInstances,
  processPseudonyms,
  proposals,
  users,
} from '@op/db/schema';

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

export const proposalPseudonymKey = (
  proposalProfileId: string,
  profileId: string,
) => `${proposalProfileId}:${profileId}`;

export async function getProposalPseudonyms({
  pairs,
  db = defaultDb,
}: {
  pairs: Array<{ proposalProfileId: string; profileId: string }>;
  db?: DbClient;
}): Promise<ReadonlyMap<string, number>> {
  if (pairs.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({
      proposalProfileId: proposals.profileId,
      profileId: users.profileId,
      number: processPseudonyms.number,
    })
    .from(proposals)
    .innerJoin(
      processInstances,
      eq(processInstances.id, proposals.processInstanceId),
    )
    .innerJoin(
      processPseudonyms,
      and(
        eq(processPseudonyms.profileId, processInstances.profileId),
        eq(processPseudonyms.isAnonymous, true),
      ),
    )
    .innerJoin(users, eq(users.authUserId, processPseudonyms.authUserId))
    .where(
      and(
        inArray(proposals.profileId, [
          ...new Set(pairs.map((pair) => pair.proposalProfileId)),
        ]),
        inArray(users.profileId, [
          ...new Set(pairs.map((pair) => pair.profileId)),
        ]),
      ),
    );

  const wanted = new Set(
    pairs.map((pair) =>
      proposalPseudonymKey(pair.proposalProfileId, pair.profileId),
    ),
  );
  const numbers = new Map<string, number>();
  for (const row of rows) {
    if (!row.profileId) {
      continue;
    }
    const key = proposalPseudonymKey(row.proposalProfileId, row.profileId);
    if (wanted.has(key)) {
      numbers.set(key, row.number);
    }
  }
  return numbers;
}
