import { db, eq } from '@op/db/client';
import { ProposalStatus, proposals } from '@op/db/schema';
import { Events } from '@op/events';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { CommonError, UnauthorizedError, ValidationError } from '../../utils';
import { assertProfileAccess, assertUserByAuthId } from '../assert';
import { writeOutboxEvent } from '../notifications/writeOutboxEvent';
import { getProposalAccessContext } from './getProposalAccessContext';
import type { RejectProposalInput } from './schemas/rejectProposal';

export type RejectProposalResult = {
  processInstanceId: string;
  proposalId: string;
};

/**
 * Move a proposal to `REJECTED`, for admins of its decision. The proposal
 * stops advancing through phases, being reviewed, and being votable. Lists
 * show it only under "Not advanced" or when filtered by status; its detail
 * page stays readable.
 *
 * A draft has never been submitted, so there is nothing to reject.
 *
 * Three DB round-trips, matching `mergeProposals`: read the proposal (+ its
 * instance profile), assert admin on that profile, then write. We intentionally
 * do NOT set `lastEditedByProfileId` here — recording who rejected is deferred
 * (ONE-931), and the incidental crumb would cost an extra caller lookup for a
 * value any later edit overwrites.
 *
 * The dialog also collects a reason and an optional note. Neither has a column
 * yet, so the `proposal/rejected` outbox event carries both to the email and
 * the bell.
 */
export async function rejectProposal({
  proposalId,
  reason,
  note,
  user,
}: RejectProposalInput & { user: User }): Promise<RejectProposalResult> {
  const [context, actor] = await Promise.all([
    getProposalAccessContext(proposalId),
    assertUserByAuthId(user.id),
  ]);

  await assertProfileAccess({
    user,
    profileId: context.instance.profileId,
    permissions: { decisions: permission.ADMIN },
  });

  if (context.status === ProposalStatus.DRAFT) {
    throw new ValidationError('A draft proposal cannot be rejected');
  }

  const actorProfileId = actor.profileId;
  if (!actorProfileId) {
    throw new UnauthorizedError('User must have an active profile');
  }

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(proposals)
      .set({
        status: ProposalStatus.REJECTED,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(proposals.id, proposalId))
      .returning({ id: proposals.id });

    if (!updated) {
      throw new CommonError('Failed to reject proposal');
    }

    await writeOutboxEvent({
      eventName: Events.proposalRejected.name,
      payload: {
        proposalId,
        reason,
        note,
        actorAuthUserId: user.id,
        sourceProfileId: actorProfileId,
      },
      db: tx,
    });
  });

  return {
    processInstanceId: context.processInstanceId,
    proposalId: context.proposalId,
  };
}
