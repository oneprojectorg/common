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
  const currentIndex =
    currentPhaseId === null ? -1 : getPhaseIndex({ phases }, currentPhaseId);

  // Unknown phases hide the placeholder instead of throwing: a UI-only
  // placeholder must not take a page down.
  if (anchorIndex === -1 || (currentPhaseId !== null && currentIndex === -1)) {
    return null;
  }

  return {
    beforePhaseId,
    state: currentIndex >= anchorIndex ? 'skipped' : 'upcoming',
  };
}
