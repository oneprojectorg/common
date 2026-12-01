import type { DbClient } from '@op/db/client';

import { getProposalIdsForPhase } from './getProposalsForPhase';
import { isLegacyInstanceData } from './isLegacyInstance';
import type { PhaseInstanceData } from './schemas/instanceData';
import { getPreviousPhases } from './utils/phaseOrder';

/**
 * An unconfirmed selection into the phase that an admin can still act on,
 * because `submitManualSelection` needs a published instance: picks held for
 * approval, or candidates from the previous phase an admin can still select,
 * pipeline or not. An empty selection with nothing left to pick can never be
 * confirmed, so it is not pending.
 */
export const hasPendingSelection = async ({
  dbClient,
  instanceId,
  instanceData,
  currentStateId,
  phases,
}: {
  dbClient: DbClient;
  instanceId: string;
  instanceData: unknown;
  currentStateId: string;
  phases: PhaseInstanceData[];
}): Promise<boolean> => {
  // `submitManualSelection` rejects a legacy instance, so no admin can ever
  // confirm its selection — it is never pending.
  if (isLegacyInstanceData(instanceData)) {
    return false;
  }

  const inbound = await dbClient.query.stateTransitionHistory.findFirst({
    where: { processInstanceId: instanceId, toStateId: currentStateId },
    orderBy: { transitionedAt: 'desc' },
    columns: { selectionConfirmedAt: true },
    with: {
      transitionProposals: { columns: { proposalId: true }, limit: 1 },
    },
  });
  if (!inbound || inbound.selectionConfirmedAt !== null) {
    return false;
  }

  if (inbound.transitionProposals.length > 0) {
    return true;
  }

  const previousPhase = getPreviousPhases({ phases }, currentStateId).at(-1);
  if (!previousPhase) {
    return false;
  }

  const candidateIds = await getProposalIdsForPhase({
    instance: { id: instanceId, instanceData, currentStateId },
    phaseId: previousPhase.phaseId,
    db: dbClient,
  });
  return candidateIds.length > 0;
};
