import { db, eq } from '@op/db/client';
import { ProcessStatus, processInstances } from '@op/db/schema';
import { logger } from '@op/logging';

import {
  SelectionAwaitingApprovalError,
  assertInboundSelectionApproved,
} from './advancePhase';
import { invalidateDecisionInstance } from './decisionCache';
import { resolvePhases, resolvePhasesForAll } from './instancePhases';
import { lockProcessInstanceOrThrow } from './lockProcessInstance';
import { isDecisionComplete } from './utils/decisionCompletion';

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
      await invalidateDecisionInstance(instance.id);
    } catch (error) {
      // The admin's confirmation needs a published instance; the sweep after
      // the confirm completes the decision.
      if (error instanceof SelectionAwaitingApprovalError) {
        continue;
      }

      result.failed++;
      result.errors.push({
        processInstanceId: instance.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      logger.error('Failed to complete an ended decision', {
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
 * no longer qualifies.
 */
const completeDecisionWithLock = ({
  instanceId,
  now,
}: {
  instanceId: string;
  now: string;
}): Promise<boolean> =>
  db.transaction(async (tx) => {
    const locked = await lockProcessInstanceOrThrow({ db: tx, instanceId });
    const { currentStateId } = locked;
    if (locked.status !== ProcessStatus.PUBLISHED || !currentStateId) {
      return false;
    }

    const { phases } = await resolvePhases({
      instance: { id: instanceId, instanceData: locked.instanceData },
      db: tx,
    });
    if (!isDecisionComplete({ phases, currentStateId, now })) {
      return false;
    }

    await assertInboundSelectionApproved({
      db: tx,
      instanceId,
      phaseId: currentStateId,
    });

    await tx
      .update(processInstances)
      .set({ status: ProcessStatus.COMPLETED, updatedAt: now })
      .where(eq(processInstances.id, instanceId));

    return true;
  });
