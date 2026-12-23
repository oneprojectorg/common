import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { NotFoundError } from '../../utils';
import { getCachedInstance } from './getCachedInstance';
import { computeDaysLeft } from './getPhaseReviewProgress';
import { getProfileIdsWithDecisionPermission } from './getProfileIdsWithDecisionPermission';
import { getPhases } from './instancePhases';
import { isDecisionPublic } from './isDecisionPublic';
import { decisionPermission } from './permissions';
import { assertDecisionAdmin, listPhases, phaseIdOf } from './phaseHelpers';
import type { VotingProgress } from './schemas/votingProgress';
import { isInviteOnlyPhase } from './utils/phaseInviteePermissions';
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

  // The reads run beside the assert; a denied caller gets its rejection and
  // never sees their results.
  const [, memberProfileIds, isPublicVoting, voterProfileIds, phases] =
    await Promise.all([
      assertDecisionAdmin({ user, decisionProfileId: instance.profileId }),
      instance.profileId
        ? getEligibleVoterProfileIds({
            decisionProfileId: instance.profileId,
            processInstanceId,
            currentStateId: instance.currentStateId,
          })
        : [],
      instance.profileId
        ? isDecisionPublic({
            profileId: instance.profileId,
            permissions: VOTE_PERMISSIONS,
          })
        : false,
      getVoterProfileIds({ processInstanceId }),
      getPhases({ instance }),
    ]);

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
 * The members who may vote, with the invitees of the voting phase the decision
 * is in or last passed, so turnout does not drop at the next transition.
 */
async function getEligibleVoterProfileIds({
  decisionProfileId,
  processInstanceId,
  currentStateId,
}: {
  decisionProfileId: string;
  processInstanceId: string;
  currentStateId: string | null;
}): Promise<string[]> {
  const phaseRows = await listPhases({ db, processInstanceId });
  const currentIndex = phaseRows.findIndex(
    (phase) => phaseIdOf(phase) === currentStateId,
  );
  const votingPhase = phaseRows
    .slice(0, currentIndex + 1)
    .reverse()
    .find((phase) => isVotingPhase(phase.data));

  // With no voting phase yet, the current phase counts.
  const counted = votingPhase ?? phaseRows[currentIndex];

  return getProfileIdsWithDecisionPermission({
    decisionProfileId,
    permission: permission.ADMIN | decisionPermission.VOTE,
    phase: counted
      ? {
          profileId: counted.profileId,
          rules: counted.data.rules,
          inviteOnly: isInviteOnlyPhase(counted.data),
        }
      : null,
  });
}

// One row per voter: submissions are unique per instance and profile. An
// imported paper ballot has no voter profile, so it is not a participant.
async function getVoterProfileIds({
  processInstanceId,
}: {
  processInstanceId: string;
}): Promise<string[]> {
  const submissions = await db.query.decisionsVoteSubmissions.findMany({
    where: { processInstanceId, submittedByProfileId: { isNotNull: true } },
    columns: { submittedByProfileId: true },
  });

  return submissions.flatMap(({ submittedByProfileId }) =>
    submittedByProfileId ? [submittedByProfileId] : [],
  );
}
