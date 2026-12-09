/**
 * Phase-order navigation over a phase list. Phase order IS the array order
 * (first = initial, last = final): the blob has no rank, and a list built from
 * rows is already in `sortOrder` order (see `listPhasesByInstance`). Takes any
 * `{ phases }` source: the server passes a resolved instance, the client its
 * wire `instanceData`. Client-safe: no server-only imports.
 */

export const MAX_PHASES_PER_DECISION = 30;

export const STARTED_PHASES_LOCKED =
  'Phases up to the current phase cannot be added, removed or reordered';
export const CURRENT_PHASE_UNDELETABLE = 'The current phase cannot be deleted';
export const CURRENT_PHASE_MISSING =
  'The current phase is missing, so phases cannot be added, removed or reordered';

/**
 * Whether a new order keeps every phase up to the current one in place.
 * Nothing has started without a current phase, so any order keeps them.
 */
export function getStartedPhasesChange({
  before,
  after,
  currentPhaseId,
}: {
  before: readonly string[];
  after: readonly string[];
  currentPhaseId: string | null;
}): 'kept' | 'changed' | 'currentPhaseMissing' {
  if (currentPhaseId === null || isOrderKept({ before, after })) {
    return 'kept';
  }

  const currentIndex = before.indexOf(currentPhaseId);
  if (currentIndex === -1) {
    return 'currentPhaseMissing';
  }

  return before
    .slice(0, currentIndex + 1)
    .every((phaseId, index) => after[index] === phaseId)
    ? 'kept'
    : 'changed';
}

function isOrderKept({
  before,
  after,
}: {
  before: readonly string[];
  after: readonly string[];
}): boolean {
  return (
    before.length === after.length &&
    before.every((phaseId, index) => after[index] === phaseId)
  );
}

export interface PhaseSource<Phase extends { phaseId: string }> {
  phases?: readonly Phase[];
}

/** Index of `phaseId` in the instance's phase ordering; `-1` when absent. */
export function getPhaseIndex(
  source: PhaseSource<{ phaseId: string }>,
  phaseId: string,
): number {
  return (source.phases ?? []).findIndex((p) => p.phaseId === phaseId);
}

/**
 * True when `phaseId` sits at or before `referencePhaseId` in the phase
 * ordering. False when either phase is not configured on the instance, so
 * gates using this fail closed on unknown phases.
 */
export function isPhaseAtOrBefore(
  source: PhaseSource<{ phaseId: string }>,
  phaseId: string,
  referencePhaseId: string,
): boolean {
  const target = getPhaseIndex(source, phaseId);
  const reference = getPhaseIndex(source, referencePhaseId);
  return target !== -1 && reference !== -1 && target <= reference;
}

/**
 * The phases strictly before `phaseId` in the ordering, in phase order.
 * Empty when `phaseId` is the first phase or is not configured.
 */
export function getPreviousPhases<Phase extends { phaseId: string }>(
  source: PhaseSource<Phase>,
  phaseId: string,
): Phase[] {
  const index = getPhaseIndex(source, phaseId);
  if (index <= 0) {
    return [];
  }
  return (source.phases ?? []).slice(0, index);
}

/**
 * The phase `phaseId`, then the earlier phases from nearest to farthest.
 * Empty when `phaseId` is not configured.
 */
export function getPhaseThenPreviousPhases<Phase extends { phaseId: string }>({
  source,
  phaseId,
}: {
  source: PhaseSource<Phase>;
  phaseId: string;
}): Phase[] {
  const index = getPhaseIndex(source, phaseId);
  return (source.phases ?? []).slice(0, index + 1).reverse();
}

/**
 * True when the phase `phaseId` is strictly before `currentStateId` in the
 * phase ordering — i.e. the instance has moved past it, so anything the phase
 * produced is final. False when either phase is not configured on the
 * instance, or when `currentStateId` is unknown, so gates using this fail
 * closed.
 */
export function hasPhaseEnded(
  source: PhaseSource<{ phaseId: string }>,
  phaseId: string,
  currentStateId: string | null | undefined,
): boolean {
  if (!currentStateId) {
    return false;
  }
  const target = getPhaseIndex(source, phaseId);
  const current = getPhaseIndex(source, currentStateId);
  return target !== -1 && current !== -1 && target < current;
}
