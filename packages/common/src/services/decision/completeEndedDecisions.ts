import { and, db, eq } from '@op/db/client';
import { ProcessStatus, processInstances } from '@op/db/schema';
import { logger } from '@op/logging';

import { invalidateDecisionInstance } from './decisionCache';
import { hasPendingSelection } from './hasPendingSelection';
import { resolvePhases, resolvePhasesForAll } from './instancePhases';
import { lockProcessInstance } from './lockProcessInstance';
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

  const published = await db.query.processInstances.findMany({
    where: { status: ProcessStatus.PUBLISHED },
    columns: { id: true, instanceData: true, currentStateId: true },
  });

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

const completeDecisionWithLock = ({
  instanceId,
  now,
}: {
  instanceId: string;
  now: string;
}): Promise<boolean> =>
  db.transaction(async (tx) => {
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
      await hasPendingSelection({
        dbClient: tx,
        instanceId,
        instanceData: locked.instanceData,
        currentStateId,
        phases,
      })
    ) {
      return false;
    }

    // A failed final result run leaves an unsuccessful row as its latest
    // trace (processResults stamps its own failure row, and onPhaseAdvanced
    // swallows the error). Completing then would make the decision terminal
    // with no readable results, so stay published until a retry or an admin
    // writes a successful row.
    const latestResult = await tx.query.decisionProcessResults.findFirst({
      where: { processInstanceId: instanceId },
      orderBy: { executedAt: 'desc' },
      columns: { success: true },
    });
    if (latestResult?.success === false) {
      return false;
    }

    const [completed] = await tx
      .update(processInstances)
      .set({
        status: ProcessStatus.COMPLETED,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(processInstances.id, instanceId),
          eq(processInstances.status, ProcessStatus.PUBLISHED),
        ),
      )
      .returning({ id: processInstances.id });

    return completed !== undefined;
  });
