import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { NotFoundError } from '../../utils';
import { toInviteOnlyPhase } from '../access';
import { getCachedInstance } from './getCachedInstance';
import { computeDaysLeft } from './getPhaseReviewProgress';
import { getProfileIdsWithDecisionPermission } from './getProfileIdsWithDecisionPermission';
import { getPhases } from './instancePhases';
import { isDecisionPublic } from './isDecisionPublic';
import { decisionPermission } from './permissions';
import { assertDecisionAdmin, listPhases, phaseIdOf } from './phaseHelpers';
import type { VotingProgress } from './schemas/votingProgress';
import { isVotingPhase } from './utils/phaseSettings';

// The permissions submitVote admits.
const VOTE_PERMISSIONS = [
  { decisions: permission.ADMIN },
  { decisions: decisionPermission.VOTE },
];

export async function getVotingProgress({
  user,
  processInstanceId,
}: {
  user: User;
  processInstanceId: string;
}): Promise<VotingProgress> {
  const instance = await getCachedInstance(processInstanceId);

  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  const { profileId: decisionProfileId } = instance;

  // The reads run beside the assert; a denied caller gets its rejection and
  // never sees their results.
  const [, eligibility, voterProfileIds, phases] = await Promise.all([
    assertDecisionAdmin({ user, decisionProfileId }),
    decisionProfileId
      ? getVotingEligibility({
          decisionProfileId,
          processInstanceId,
          currentStateId: instance.currentStateId,
        })
      : { memberProfileIds: [], isPublicVoting: false },
    getVoterProfileIds({ processInstanceId }),
    getPhases({ instance }),
  ]);
  const { memberProfileIds, isPublicVoting } = eligibility;

  // Public voting admits every voter; otherwise a voter who lost the vote
  // permission is not counted, so turnout stays at most 100%.
  const eligibleProfileIds = new Set(memberProfileIds);
  if (isPublicVoting) {
    voterProfileIds.forEach((id) => eligibleProfileIds.add(id));
  }
  const participantsVotedCount = voterProfileIds.filter((id) =>
    eligibleProfileIds.has(id),
  ).length;
  const participantsEligibleCount = eligibleProfileIds.size;

  return {
    participantsVotedCount,
    participantsEligibleCount,
    turnoutPercentage:
      participantsEligibleCount === 0
        ? 0
        : Math.round(
            (participantsVotedCount / participantsEligibleCount) * 100,
          ),
    daysLeft: instance.currentStateId
      ? computeDaysLeft({ phaseId: instance.currentStateId, phases })
      : null,
  };
}

/**
 * Who may vote, judged by the voting phase the decision is in or has last
 * passed. Its invite list still decides who was eligible after the decision
 * has moved on, so turnout does not change at the next transition.
 */
async function getVotingEligibility({
  decisionProfileId,
  processInstanceId,
  currentStateId,
}: {
  decisionProfileId: string;
  processInstanceId: string;
  currentStateId: string | null;
}): Promise<{ memberProfileIds: string[]; isPublicVoting: boolean }> {
  const phaseRows = await listPhases({ db, processInstanceId });
  const currentIndex = phaseRows.findIndex(
    (phase) => phaseIdOf(phase) === currentStateId,
  );
  const votingPhase = phaseRows
    .slice(0, currentIndex + 1)
    .reverse()
    .find((phase) => isVotingPhase(phase.data));
  const inviteOnlyPhase = votingPhase?.data.inviteOnly
    ? toInviteOnlyPhase({
        phaseProfileId: votingPhase.profileId,
        data: votingPhase.data,
      })
    : null;

  const [memberProfileIds, isPublicVoting] = await Promise.all([
    getProfileIdsWithDecisionPermission({
      decisionProfileId,
      permission: permission.ADMIN | decisionPermission.VOTE,
      // With no voting phase yet, the current phase decides.
      inviteOnlyPhase: votingPhase ? inviteOnlyPhase : undefined,
    }),
    // The public is never on an invite list.
    inviteOnlyPhase
      ? false
      : isDecisionPublic({
          profileId: decisionProfileId,
          permissions: VOTE_PERMISSIONS,
        }),
  ]);

  return { memberProfileIds, isPublicVoting };
}

// One row per voter: submissions are unique per instance and profile.
async function getVoterProfileIds({
  processInstanceId,
}: {
  processInstanceId: string;
}): Promise<string[]> {
  const submissions = await db.query.decisionsVoteSubmissions.findMany({
    where: { processInstanceId },
    columns: { submittedByProfileId: true },
  });

  return submissions.map((submission) => submission.submittedByProfileId);
}
