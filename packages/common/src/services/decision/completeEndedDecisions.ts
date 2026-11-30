import { and, db, eq } from '@op/db/client';
import { ProcessStatus, processInstances } from '@op/db/schema';
import { logger } from '@op/logging';

import { invalidateDecisionInstance } from './decisionCache';
import { resolvePhasesForAll } from './instancePhases';
import { isDecisionComplete } from './utils/decisionCompletion';

export interface CompleteEndedDecisionsResult {
  completed: number;
  failed: number;
  errors: Array<{ processInstanceId: string; error: string }>;
}

/**
 * Mark every published decision whose last phase has ended as completed
 * (see `isDecisionComplete` for the exact rule). Called by cron after
 * `processDecisionsTransitions`, so a decision whose final transition fired
 * in the same run completes immediately instead of a day later. Idempotent
 * and unbounded by date, so the first run also completes decisions that
 * ended before this sweep existed.
 */
export async function completeEndedDecisions({
  now = new Date().toISOString(),
}: { now?: string } = {}): Promise<CompleteEndedDecisionsResult> {
  const result: CompleteEndedDecisionsResult = {
    completed: 0,
    failed: 0,
    errors: [],
  };

  // Phase end dates live in jsonb (phase rows, with the instanceData
  // fallback), so the candidate set narrows on the status column in SQL and
  // the end-date check runs here. This is a full sweep, not a user-facing
  // paginated read.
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
      // Optimistic lock, as in advancePhase: a concurrent advance or status
      // change makes this a no-op and the next run re-evaluates.
      const updated = await db
        .update(processInstances)
        .set({ status: ProcessStatus.COMPLETED, updatedAt: now })
        .where(
          and(
            eq(processInstances.id, instance.id),
            eq(processInstances.status, ProcessStatus.PUBLISHED),
            eq(processInstances.currentStateId, currentStateId),
          ),
        )
        .returning({ id: processInstances.id });

      if (updated.length === 0) {
        continue;
      }

      result.completed++;
      await invalidateDecisionInstance(instance.id);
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
    }
  }

  return result;
}
