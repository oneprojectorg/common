import { db } from '@op/db/client';

import { getProfileIdsWithDecisionPermission } from './getProfileIdsWithDecisionPermission';
import { decisionPermission } from './permissions';
import { listPhases, phaseIdOf } from './phaseHelpers';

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
    ...(phase && { phaseProfileId: await getPhaseProfileId(phase) }),
  });
}

const getPhaseProfileId = async ({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId: string;
}): Promise<string | null> => {
  const phases = await listPhases({ db, processInstanceId });
  return phases.find((row) => phaseIdOf(row) === phaseId)?.profileId ?? null;
};
