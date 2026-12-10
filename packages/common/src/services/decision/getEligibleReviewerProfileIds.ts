import { db } from '@op/db/client';

import type { AccessPhase } from '../access/currentPhaseAccess';
import { getProfileIdsWithDecisionPermission } from './getProfileIdsWithDecisionPermission';
import { decisionPermission } from './permissions';
import { listPhases, phaseIdOf } from './phaseHelpers';
import { isInviteOnlyPhase } from './utils/phaseInviteePermissions';

/**
 * Personal profile ids of every member currently holding the REVIEW
 * capability on the given decision profile. Shared by generation and backfill
 * so both resolve eligibility identically.
 *
 * The invitees of `phase` count. Omit it for the decision's current phase.
 */
export async function getEligibleReviewerProfileIds({
  decisionProfileId,
  phase,
}: {
  decisionProfileId: string;
  phase?: { processInstanceId: string; phaseId: string };
}): Promise<string[]> {
  return getProfileIdsWithDecisionPermission({
    decisionProfileId,
    permission: decisionPermission.REVIEW,
    ...(phase && { phase: await getAccessPhase(phase) }),
  });
}

const getAccessPhase = async ({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId: string;
}): Promise<AccessPhase | null> => {
  const phases = await listPhases({ db, processInstanceId });
  const row = phases.find((candidate) => phaseIdOf(candidate) === phaseId);
  return row
    ? {
        profileId: row.profileId,
        rules: row.data.rules,
        inviteOnly: isInviteOnlyPhase(row.data),
      }
    : null;
};
