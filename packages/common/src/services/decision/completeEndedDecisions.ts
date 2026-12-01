import { type DbClient, db, eq } from '@op/db/client';
import { ProcessStatus, processInstances } from '@op/db/schema';
import { logger } from '@op/logging';

import { invalidateDecisionInstance } from './decisionCache';
import { getProposalIdsForPhase } from './getProposalsForPhase';
import { resolvePhases, resolvePhasesForAll } from './instancePhases';
import { isLegacyInstanceData } from './isLegacyInstance';
import { lockProcessInstance } from './lockProcessInstance';
import type { PhaseInstanceData } from './schemas/instanceData';
import { isDecisionComplete } from './utils/decisionCompletion';
import { getPreviousPhases } from './utils/phaseOrder';

export interface CompleteEndedDecisionsResult {
  completed: number;
  failed: number;
  errors: Array<{ processInstanceId: string; error: string }>;
}

export async function completeEndedDecisions({
  now = new Date().toISOString(),
}: { now?: string } = {}): Promise<CompleteEndedDecisionsResult> {
  const result: CompleteEndedDecisionsResult = {
    completed: 0,
    failed: 0,
    errors: [],
  };

  const published = await db
    .select({
      id: processInstances.id,
      instanceData: processInstances.instanceData,
      currentStateId: processInstances.currentStateId,
    })
    .from(processInstances)
    .where(eq(processInstances.status, ProcessStatus.PUBLISHED));

  const instances = await resolvePhasesForAll({ instances: published });

  for (const instance of instances) {
    const { currentStateId } = instance;
    if (
      !currentStateId ||
      !isDecisionComplete({ phases: instance.phases, currentStateId, now })
    ) {
      continue;
    }

    try {
      if (!(await completeDecisionWithLock({ instanceId: instance.id, now }))) {
        continue;
      }

      result.completed++;
    } catch (error) {
      result.failed++;
      result.errors.push({
        processInstanceId: instance.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      logger.error('Failed to complete an ended decision', {
        error,
        processInstanceId: instance.id,
      });
      continue;
    }

    // The decision completed; a stale cache is not a failed completion.
    try {
      await invalidateDecisionInstance(instance.id);
    } catch (error) {
      logger.error('Failed to invalidate a completed decision cache', {
        error,
        processInstanceId: instance.id,
      });
    }
  }

  return result;
}

/**
 * The scan above runs on a snapshot, so the write re-reads the status and
 * phases under the lock every phase writer takes. False means the decision
 * no longer qualifies, or its last phase's selection still awaits an admin.
 */
const completeDecisionWithLock = ({
  instanceId,
  now,
}: {
  instanceId: string;
  now: string;
}): Promise<boolean> =>
  db.transaction(async (tx) => {
    // A row deleted since the scan is a skip, not a failure.
    const locked = await lockProcessInstance({ db: tx, instanceId });
    const currentStateId = locked?.currentStateId;
    if (
      !locked ||
      locked.status !== ProcessStatus.PUBLISHED ||
      !currentStateId
    ) {
      return false;
    }

    const { phases } = await resolvePhases({
      instance: { id: instanceId, instanceData: locked.instanceData },
      db: tx,
    });
    if (!isDecisionComplete({ phases, currentStateId, now })) {
      return false;
    }

    if (
      await awaitsSelectionConfirmation({
        dbClient: tx,
        instanceId,
        instanceData: locked.instanceData,
        currentStateId,
        phases,
      })
    ) {
      return false;
    }

    await tx
      .update(processInstances)
      .set({
        status: ProcessStatus.COMPLETED,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(processInstances.id, instanceId));

    return true;
  });

/**
 * An unconfirmed selection into the ended phase defers completion while an
 * admin can still act on it, because `submitManualSelection` needs a
 * published instance: picks held for approval, or candidates from the
 * previous phase an admin can still select, pipeline or not. An empty
 * selection with nothing left to pick can never be confirmed, so it does
 * not hold the decision open.
 */
export const awaitsSelectionConfirmation = async ({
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
  // confirm its selection — it must not hold completion.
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
