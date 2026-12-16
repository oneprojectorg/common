import { type DbClient, db as defaultDb, eq, inArray } from '@op/db/client';
import { decisionProcessTransitions } from '@op/db/schema';
import type { ProcessInstance } from '@op/db/schema';
import { logger } from '@op/logging';

import { CommonError } from '../../utils';
import { buildExpectedTransitions } from './buildExpectedTransitions';
import { attachPhaseRows } from './instancePhases';
import {
  type ProcessPhaseWithProfile,
  resolveTransitionPhaseRowIds,
} from './phaseHelpers';

export interface UpdateTransitionsInput {
  processInstance: Pick<
    ProcessInstance,
    'id' | 'instanceData' | 'currentStateId'
  >;
  // The instance's rows as the caller's write left them.
  phases: ProcessPhaseWithProfile[];
  db?: DbClient;
}

export interface UpdateTransitionsResult {
  updated: number;
  created: number;
  deleted: number;
}

/**
 * Updates transition records for a process instance when phase dates change.
 * Only handles phases with date-based advancement (rules.advancement.method === 'date').
 * This function:
 * - Updates existing transitions with new scheduled dates
 * - Creates new transitions for newly added date-based phases
 * - Deletes transitions for phases that no longer use date-based advancement
 * - Prevents updates to completed transitions (results phase is locked)
 */
export async function updateTransitionsForProcess({
  processInstance,
  phases,
  db = defaultDb,
}: UpdateTransitionsInput): Promise<UpdateTransitionsResult> {
  try {
    const expectedTransitions = resolveTransitionPhaseRowIds({
      phases,
      transitions: buildExpectedTransitions(
        await attachPhaseRows({
          instance: processInstance,
          storedPhases: phases,
          db,
        }),
      ),
    });

    // Get existing transitions
    const existingTransitions =
      await db._query.decisionProcessTransitions.findMany({
        where: eq(
          decisionProcessTransitions.processInstanceId,
          processInstance.id,
        ),
        orderBy: (transitions, { asc }) => [asc(transitions.scheduledDate)],
      });

    const result: UpdateTransitionsResult = {
      updated: 0,
      created: 0,
      deleted: 0,
    };

    // Calculate transitions to delete upfront (those not in expected set and not completed)
    // Use composite key (fromStateId:toStateId) to match both fields
    const expectedTransitionKeys = new Set(
      expectedTransitions.map(
        (transition) => `${transition.fromStateId}:${transition.toStateId}`,
      ),
    );
    const transitionsToDelete = existingTransitions.filter(
      (transition) =>
        !expectedTransitionKeys.has(
          `${transition.fromStateId}:${transition.toStateId}`,
        ) && !transition.completedAt,
    );

    // Partition expected transitions into updates and creates
    const toCreate: typeof expectedTransitions = [];
    const toUpdate: {
      id: string;
      scheduledDate: string;
      fromPhaseId: string | null;
      toPhaseId: string | null;
    }[] = [];

    for (const expected of expectedTransitions) {
      const existing = existingTransitions.find(
        (transition) =>
          transition.fromStateId === expected.fromStateId &&
          transition.toStateId === expected.toStateId,
      );

      if (existing) {
        // If transition is already completed, don't update it (results phase is locked)
        if (existing.completedAt) {
          continue;
        }

        if (
          existing.scheduledDate !== expected.scheduledDate ||
          existing.fromPhaseId !== expected.fromPhaseId ||
          existing.toPhaseId !== expected.toPhaseId
        ) {
          toUpdate.push({
            id: existing.id,
            scheduledDate: expected.scheduledDate,
            fromPhaseId: expected.fromPhaseId,
            toPhaseId: expected.toPhaseId,
          });
        }
      } else {
        toCreate.push(expected);
      }
    }

    // Execute all DB operations concurrently
    const ops: Promise<void>[] = [];

    // Batch delete
    if (transitionsToDelete.length > 0) {
      const idsToDelete = transitionsToDelete.map((t) => t.id);
      ops.push(
        db
          .delete(decisionProcessTransitions)
          .where(inArray(decisionProcessTransitions.id, idsToDelete))
          .then(() => {}),
      );
    }

    // Batch insert
    if (toCreate.length > 0) {
      ops.push(
        db
          .insert(decisionProcessTransitions)
          .values(toCreate)
          .then(() => {}),
      );
    }

    // Updates must remain individual (different values per row)
    for (const { id, ...update } of toUpdate) {
      ops.push(
        db
          .update(decisionProcessTransitions)
          .set(update)
          .where(eq(decisionProcessTransitions.id, id))
          .then(() => {}),
      );
    }

    await Promise.all(ops);

    result.updated = toUpdate.length;
    result.created = toCreate.length;
    result.deleted = transitionsToDelete.length;

    return result;
  } catch (error) {
    if (error instanceof CommonError) {
      throw error;
    }
    logger.error('Error updating transitions for process', { error });
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error';
    throw new CommonError(
      `Failed to update process transitions: ${errorMessage}`,
    );
  }
}
