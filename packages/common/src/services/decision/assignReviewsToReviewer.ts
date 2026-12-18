import { and, db, desc, eq, inArray } from '@op/db/client';
import {
  decisionTransitionProposals,
  proposals,
  stateTransitionHistory,
} from '@op/db/schema';

import { NotFoundError, ValidationError } from '../../utils';
import { getEligibleReviewerProfileIds } from './getEligibleReviewerProfileIds';
import { getProposalIdsForPhase } from './getProposalsForPhase';
import { insertReviewAssignments } from './insertReviewAssignments';
import { getPhases } from './instancePhases';
import {
  getReviewerPseudonyms,
  shownReviewerProfileId,
} from './reviewerPseudonyms';
import { getPhaseIndex } from './utils/phaseOrder';

export interface AssignReviewsToReviewerInput {
  instanceId: string;
  phaseId: string;
  reviewerProfileId: string;
  proposalIds: string[];
}

/**
 * Manually assign a reviewer to proposals in a phase (admin action).
 *
 * Produces rows identical in shape to the automatic phase-advancement path
 * (`generateReviewAssignments`): each assignment carries the proposal history
 * snapshot captured by the most recent transition into the phase, when one
 * exists (reviewer UI falls back to the live proposal otherwise). Reviewers
 * are never assigned their own proposals; existing assignments are left
 * untouched via `onConflictDoNothing`.
 *
 * Assignments are rejected for completed phases (any phase ordered before the
 * instance's current phase), and every proposal must be in the phase's pool —
 * so drafts, merged-away, deleted and moderation-detached rows can never be
 * assigned. Any
 * id outside the pool rejects the whole request.
 *
 * Returns the number of assignments created.
 */
export async function assignReviewsToReviewer({
  instanceId,
  phaseId,
  reviewerProfileId,
  proposalIds,
}: AssignReviewsToReviewerInput): Promise<number> {
  if (proposalIds.length === 0) {
    throw new ValidationError('No proposals selected');
  }

  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: {
      id: true,
      profileId: true,
      currentStateId: true,
      instanceData: true,
    },
  });

  if (!instance) {
    throw new NotFoundError('Decision instance not found');
  }

  // Mirror the automatic path: only members holding the REVIEW capability on
  // the decision profile can be assigned reviews.
  const decisionProfileId = instance.profileId;
  const eligibleReviewerProfileIds = decisionProfileId
    ? await getEligibleReviewerProfileIds({ decisionProfileId })
    : [];
  const reviewerPseudonyms = await getReviewerPseudonyms(
    decisionProfileId,
    eligibleReviewerProfileIds,
  );

  // An anonymous reviewer is addressed only by the id the admin sees.
  const realReviewerProfileId = decisionProfileId
    ? eligibleReviewerProfileIds.find(
        (profileId) =>
          shownReviewerProfileId(
            decisionProfileId,
            profileId,
            reviewerPseudonyms.get(profileId),
          ) === reviewerProfileId,
      )
    : undefined;

  if (!realReviewerProfileId) {
    throw new ValidationError(
      'Reviewer is not eligible to review in this process',
    );
  }

  const phaseData = { phases: await getPhases({ instance }) };
  const phaseCount = phaseData.phases.length;
  const currentPhaseIndex = instance.currentStateId
    ? getPhaseIndex(phaseData, instance.currentStateId)
    : -1;
  const targetPhaseIndex = getPhaseIndex(phaseData, phaseId);

  // Phases always resolve. A decision with no phases stays permissive; an unknown
  // phaseId is rejected: it would create rows no phase-scoped query can see.
  if (phaseCount > 0 && targetPhaseIndex < 0) {
    throw new ValidationError('Unknown phase for this process');
  }

  if (
    currentPhaseIndex >= 0 &&
    targetPhaseIndex >= 0 &&
    targetPhaseIndex < currentPhaseIndex
  ) {
    throw new ValidationError('Cannot assign reviews in a completed phase');
  }

  const [phaseProposalIds, selectedProposals, latestTransition] =
    await Promise.all([
      getProposalIdsForPhase({ instance, phaseId }),
      db
        .select({
          id: proposals.id,
          submittedByProfileId: proposals.submittedByProfileId,
        })
        .from(proposals)
        .where(
          and(
            inArray(proposals.id, proposalIds),
            eq(proposals.processInstanceId, instanceId),
          ),
        ),
      db
        .select({ id: stateTransitionHistory.id })
        .from(stateTransitionHistory)
        .where(
          and(
            eq(stateTransitionHistory.processInstanceId, instanceId),
            eq(stateTransitionHistory.toStateId, phaseId),
          ),
        )
        .orderBy(desc(stateTransitionHistory.transitionedAt))
        .limit(1),
    ]);

  const pool = new Set(phaseProposalIds);
  const outsidePool = proposalIds.filter((id) => !pool.has(id));

  if (outsidePool.length > 0) {
    throw new ValidationError(
      `Not available for review in this phase: ${outsidePool.join(', ')}`,
    );
  }

  if (selectedProposals.length === 0) {
    throw new NotFoundError('No matching proposals in this process');
  }

  const transitionHistoryId = latestTransition[0]?.id;

  const transitionProposalRows = transitionHistoryId
    ? await db
        .select({
          proposalId: decisionTransitionProposals.proposalId,
          proposalHistoryId: decisionTransitionProposals.proposalHistoryId,
        })
        .from(decisionTransitionProposals)
        .where(
          and(
            eq(
              decisionTransitionProposals.transitionHistoryId,
              transitionHistoryId,
            ),
            inArray(decisionTransitionProposals.proposalId, proposalIds),
          ),
        )
    : [];

  const historyByProposalId = new Map(
    transitionProposalRows.map((r) => [r.proposalId, r.proposalHistoryId]),
  );

  return insertReviewAssignments({
    instanceId,
    phaseId,
    assignableProposals: selectedProposals.map((proposal) => ({
      proposalId: proposal.id,
      submittedByProfileId: proposal.submittedByProfileId,
      assignedProposalHistoryId: historyByProposalId.get(proposal.id) ?? null,
      reviewerProfileIds: [realReviewerProfileId],
    })),
  });
}
