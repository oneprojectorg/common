import {
  trackPhaseTransitionConfirmed,
  trackResultsPhaseReached,
} from '@op/analytics';
import { Events, event } from '@op/events';
import { logger } from '@op/logging';
import { waitUntil } from '@vercel/functions';

import type { AdvancePhaseResult } from './advancePhase';
import { processResults } from './processResults';
import { runGenerateReviewAssignments } from './runGenerateReviewAssignments';
import { scheduleResultsPublished } from './scheduleResultsPublished';
import { type PhaseInstanceData, isLastPhase } from './schemas/instanceData';
import { isReviewPhase, resolvePhaseKind } from './utils/phaseSettings';

export interface OnPhaseAdvancedInput {
  instanceId: string;
  fromPhaseId: string;
  toPhaseId: string;
  phases: PhaseInstanceData[];
  advanceResult: Omit<AdvancePhaseResult & { conflict: false }, 'phases'>;
  /** Auth user id of the admin who advanced the phase. Omit for a scheduled advance. */
  triggeredByUserId?: string;
}

/**
 * Side-effects after a phase transition commits. Runs outside the advance
 * transaction so failures here don't roll back the transition itself.
 */
export async function onPhaseAdvanced(
  input: OnPhaseAdvancedInput,
): Promise<void> {
  const targetPhase = input.phases.find((p) => p.phaseId === input.toPhaseId);

  event
    .send({
      name: Events.phaseTransitioned.name,
      data: {
        processInstanceId: input.instanceId,
        fromPhaseId: input.fromPhaseId,
        toPhaseId: input.toPhaseId,
      },
    })
    .catch((err) => {
      logger.error('Failed to send phase transition event', {
        instanceId: input.instanceId,
        error: err,
      });
    });

  const isResultsPhase = isLastPhase(input.toPhaseId, input.phases);
  trackPhaseAdvanced({ input, targetPhase, isResultsPhase });

  // Held: the attachments are not in the phase until an admin confirms them,
  // and submitManualSelection generates assignments and results then.
  if (input.advanceResult.selectionAwaitingApproval) {
    return;
  }

  if (targetPhase && isReviewPhase(targetPhase)) {
    await runGenerateReviewAssignments(input);
  }

  if (isResultsPhase) {
    // Best-effort: processResults stamps its own failure row; don't abort the post-advance flow.
    try {
      const outcome = await processResults({
        processInstanceId: input.instanceId,
      });
      scheduleResultsPublished({
        processId: input.instanceId,
        publishedByUserId: input.triggeredByUserId,
        path: 'phase_advance',
        winnerCount: outcome.selectedCount,
        isRepublish: outcome.isRepublish,
      });
    } catch (error) {
      logger.error('Error processing results for process instance', {
        instanceId: input.instanceId,
        error,
      });
    }
  }
}

function trackPhaseAdvanced({
  input,
  targetPhase,
  isResultsPhase,
}: {
  input: OnPhaseAdvancedInput;
  targetPhase?: PhaseInstanceData;
  isResultsPhase: boolean;
}): void {
  // A scheduled advance has no user, so it is attributed to the instance
  // without creating a PostHog person for it.
  const { triggeredByUserId } = input;
  const phaseProperties = {
    from_phase_id: input.fromPhaseId,
    to_phase_id: input.toPhaseId,
    to_phase_kind: targetPhase && resolvePhaseKind(targetPhase),
  };
  const distinctId = triggeredByUserId ?? input.instanceId;
  const properties = triggeredByUserId
    ? { ...phaseProperties, trigger: 'manual' }
    : {
        ...phaseProperties,
        trigger: 'automatic',
        $process_person_profile: false,
      };

  try {
    waitUntil(
      trackPhaseTransitionConfirmed(distinctId, input.instanceId, properties),
    );

    if (isResultsPhase) {
      waitUntil(
        trackResultsPhaseReached(distinctId, input.instanceId, properties),
      );
    }
  } catch (error) {
    // waitUntil throws synchronously when it does not get a promise. Off
    // Vercel (no request context) it does nothing. Swallow any error here so
    // analytics never skips review assignments or results.
    logger.error('Failed to schedule phase transition tracking', {
      instanceId: input.instanceId,
      error,
    });
  }
}
