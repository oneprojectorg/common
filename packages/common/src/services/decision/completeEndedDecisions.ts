import { trackResultsPublished } from '@op/analytics';
import { and, db, eq } from '@op/db/client';
import { ProcessStatus, processInstances } from '@op/db/schema';
import { logger } from '@op/logging';
import { waitUntil } from '@vercel/functions';

import { invalidateDecisionInstance } from './decisionCache';
import { hasPendingSelection } from './hasPendingSelection';
import { resolvePhases, resolvePhasesForAll } from './instancePhases';
import { lockProcessInstance } from './lockProcessInstance';
import { type ProcessResultsOutcome, processResults } from './processResults';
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
      const completion = await completeDecisionWithLock({
        instanceId: instance.id,
        now,
      });
      if (!completion.completed) {
        continue;
      }

      result.completed++;

      if (completion.retriedResults) {
        waitUntil(
          trackResultsPublished({
            processId: instance.id,
            path: 'completion_retry',
            winnerCount: completion.retriedResults.selectedCount,
            isRepublish: completion.retriedResults.isRepublish,
          }),
        );
      }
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
}): Promise<{
  completed: boolean;
  /** Set when results had failed before and this completion wrote them. */
  retriedResults?: ProcessResultsOutcome;
}> =>
  db.transaction(async (tx) => {
    const locked = await lockProcessInstance({ db: tx, instanceId });
    const currentStateId = locked?.currentStateId;
    if (
      !locked ||
      locked.status !== ProcessStatus.PUBLISHED ||
      !currentStateId
    ) {
      return { completed: false };
    }

    const { phases } = await resolvePhases({
      instance: { id: instanceId, instanceData: locked.instanceData },
      db: tx,
    });
    if (!isDecisionComplete({ phases, currentStateId, now })) {
      return { completed: false };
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
      return { completed: false };
    }

    const latestResult = await tx.query.decisionProcessResults.findFirst({
      where: { processInstanceId: instanceId },
      orderBy: { executedAt: 'desc' },
      columns: { success: true },
    });
    let retriedResults: ProcessResultsOutcome | undefined;
    if (latestResult?.success === false) {
      retriedResults = await processResults({
        processInstanceId: instanceId,
        tx,
        instance: {
          id: instanceId,
          instanceData: locked.instanceData,
          currentStateId,
        },
      });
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

    // A rolled-back completion took the retried results with it.
    return completed === undefined
      ? { completed: false }
      : { completed: true, retriedResults };
  });
