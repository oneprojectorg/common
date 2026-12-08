import { CommonError, ValidationError } from '../../utils';
import type { PhaseInstanceData } from './schemas/instanceData';
import type { ScheduledTransition } from './types';
import { getPhaseIndex } from './utils/phaseOrder';

/**
 * Builds expected transition records from a process instance's phase data.
 * Only creates transitions for phases with date-based advancement
 * (rules.advancement.method === 'date').
 *
 * The current phase (the first, on a draft) must have an end date; a later
 * phase without one gets its transition on the save that dates it.
 *
 * Shared by both `createTransitionsForProcess` and `updateTransitionsForProcess`.
 */
export function buildExpectedTransitions(processInstance: {
  id: string;
  phases: readonly PhaseInstanceData[];
  currentStateId: string | null;
}): ScheduledTransition[] {
  const { phases, currentStateId } = processInstance;

  if (phases.length === 0) {
    throw new CommonError(
      'Process instance must have at least one phase configured',
    );
  }

  const currentIndex = currentStateId
    ? Math.max(getPhaseIndex(processInstance, currentStateId), 0)
    : 0;
  const transitions: ScheduledTransition[] = [];

  phases.forEach((phase, index) => {
    const nextPhase = phases[index + 1];
    if (!nextPhase) {
      return;
    }

    // A phase the decision has already left can never be advanced from.
    if (index < currentIndex) {
      return;
    }

    if (phase.rules?.advancement?.method !== 'date') {
      return;
    }

    const scheduledDate = phase.endDate;

    if (!scheduledDate) {
      if (index > currentIndex) {
        return;
      }
      const phaseName = phase.name?.trim() || phase.phaseId;
      throw new ValidationError(
        `Phase "${phaseName}" must have an end date because it advances by date`,
        { phases: `Set an end date for "${phaseName}"` },
      );
    }

    // DB columns are named fromStateId/toStateId but store phase IDs
    transitions.push({
      processInstanceId: processInstance.id,
      fromStateId: phase.phaseId,
      toStateId: nextPhase.phaseId,
      scheduledDate: new Date(scheduledDate).toISOString(),
    });
  });

  return transitions;
}
