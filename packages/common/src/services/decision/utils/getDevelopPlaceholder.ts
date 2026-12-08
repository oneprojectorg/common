// Direct module import (not the barrel) to stay client-safe.
import { NotFoundError } from '../../../utils/error';
import type { DevelopPlaceholder } from '../schemas/instanceData';
import type { PhaseRules } from '../schemas/types';
import { getPhaseIndex } from './phaseOrder';
import { isDevelopPhase } from './phaseSettings';

interface DevelopPlaceholderState {
  beforePhaseId: string;
  state: 'upcoming' | 'skipped';
}

/**
 * The develop placeholder's place in the timeline, or `null` when there is
 * none to show. It is `skipped` once the current phase is its anchor phase or
 * a later one.
 */
export function getDevelopPlaceholder({
  phases,
  currentPhaseId,
  developPlaceholder,
}: {
  phases: readonly { phaseId: string; rules?: PhaseRules }[];
  currentPhaseId: string | null;
  developPlaceholder?: DevelopPlaceholder;
}): DevelopPlaceholderState | null {
  if (!developPlaceholder || phases.some(isDevelopPhase)) {
    return null;
  }

  const { beforePhaseId } = developPlaceholder;
  const anchorIndex = getPhaseIndex({ phases }, beforePhaseId);
  if (anchorIndex === -1) {
    throw new NotFoundError(
      'Phase',
      beforePhaseId,
      `The develop placeholder is configured before phase '${beforePhaseId}', which the process does not have.`,
    );
  }

  const currentIndex =
    currentPhaseId === null ? -1 : getPhaseIndex({ phases }, currentPhaseId);
  if (currentPhaseId !== null && currentIndex === -1) {
    throw new NotFoundError(
      'Phase',
      currentPhaseId,
      `The current phase '${currentPhaseId}' is not one of the process's phases.`,
    );
  }

  return {
    beforePhaseId,
    state: currentIndex >= anchorIndex ? 'skipped' : 'upcoming',
  };
}
