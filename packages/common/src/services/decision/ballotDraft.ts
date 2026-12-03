import { db, sql } from '@op/db/client';
import { type DecisionsVoteDraft, decisionsVoteDrafts } from '@op/db/schema';

import { NotFoundError } from '../../utils';
import { getIndividualProfileId } from '../access';

interface DraftKey {
  processInstanceId: string;
  authUserId: string;
}

export async function findBallotDraft({
  processInstanceId,
  authUserId,
}: DraftKey): Promise<DecisionsVoteDraft | null> {
  const profileId = await getIndividualProfileId(authUserId);
  const draft = await db.query.decisionsVoteDrafts.findFirst({
    where: { processInstanceId, profileId },
  });
  return draft ?? null;
}

export async function findBallotDraftWithPickIds({
  processInstanceId,
  authUserId,
}: DraftKey): Promise<{
  draft: DecisionsVoteDraft;
  pickIds: string[];
} | null> {
  const profileId = await getIndividualProfileId(authUserId);
  const found = await db.query.decisionsVoteDrafts.findFirst({
    where: { processInstanceId, profileId },
    with: {
      draftProposals: {
        columns: { proposalId: true },
        orderBy: { rank: 'asc', createdAt: 'asc' },
      },
    },
  });

  if (!found) {
    return null;
  }

  const { draftProposals, ...draft } = found;
  return { draft, pickIds: draftProposals.map((row) => row.proposalId) };
}

export async function ensureBallotDraft({
  processInstanceId,
  authUserId,
}: DraftKey): Promise<DecisionsVoteDraft> {
  const profileId = await getIndividualProfileId(authUserId);
  const [draft] = await db
    .insert(decisionsVoteDrafts)
    .values({ processInstanceId, profileId })
    .onConflictDoUpdate({
      target: [
        decisionsVoteDrafts.processInstanceId,
        decisionsVoteDrafts.profileId,
      ],
      set: { updatedAt: sql`(now() AT TIME ZONE 'utc'::text)` },
    })
    .returning();

  if (!draft) {
    throw new NotFoundError('Ballot draft', processInstanceId);
  }

  return draft;
}
