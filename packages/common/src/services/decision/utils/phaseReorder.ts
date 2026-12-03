/**
 * Phase reordering rules shared by the admin rail and its tests. Client-safe:
 * no server-only imports.
 */

/**
 * Whether a phase's end day belongs to the phase. Inclusive: the next phase
 * starts the day after. Exclusive: it starts on that end day.
 */
export const PHASE_END_DAY_IS_INCLUSIVE = true;

const NEXT_PHASE_GAP_DAYS = PHASE_END_DAY_IS_INCLUSIVE ? 1 : 0;
const DAY_MS = 86_400_000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export interface PhaseDates {
  startDate?: string;
  endDate?: string;
}

export type PhaseReorderBlock =
  | { reason: 'currentPhase'; phaseId: string }
  | { reason: 'pastPhase'; phaseId: string }
  | { reason: 'beforeCurrentPhase'; phaseId: string; currentPhaseId: string }
  | { reason: 'currentPhaseMissing'; phaseId: string }
  | { reason: 'resultsPhase'; phaseId: string }
  | { reason: 'afterResultsPhase'; phaseId: string; resultsPhaseId: string };

/**
 * The dates `phases` would have in the order given. The first `keepLeading`
 * phases keep their dates; every dated phase after them keeps its length and
 * follows the one before it, starting from the earliest start among them.
 * Undated phases take no time and keep no dates.
 */
export function reflowPhaseDates<Phase extends PhaseDates>({
  phases,
  keepLeading = 0,
}: {
  phases: readonly Phase[];
  keepLeading?: number;
}): Phase[] {
  const kept = phases.slice(0, keepLeading);
  const moving = phases.slice(keepLeading);
  const movingStarts = moving
    .filter(isPhaseDated)
    .map((phase) => dayOf(Date.parse(phase.startDate)));

  if (movingStarts.length === 0) {
    return [...phases];
  }

  const keptEnds = kept
    .filter(isPhaseDated)
    .map((phase) => dayOf(Date.parse(phase.endDate)));
  let cursor = Math.max(
    Math.min(...movingStarts),
    ...keptEnds.map((day) => day + NEXT_PHASE_GAP_DAYS),
  );

  const reflowed = moving.map((phase) => {
    if (!isPhaseDated(phase)) {
      return phase;
    }

    const start = Date.parse(phase.startDate);
    const end = Date.parse(phase.endDate);
    const shift = (cursor - dayOf(start)) * DAY_MS;
    cursor = Math.max(dayOf(end + shift), cursor) + NEXT_PHASE_GAP_DAYS;

    if (shift === 0) {
      return phase;
    }

    return {
      ...phase,
      startDate: shiftDate(phase.startDate, start + shift),
      endDate: shiftDate(phase.endDate, end + shift),
    };
  });

  return [...kept, ...reflowed];
}

/**
 * Why moving `movedId` from the order `before` to `after` is refused, or null
 * when it is allowed. Phases up to the current one have started and keep their
 * places; a results phase stays last. A draft passes `currentPhaseId: null`.
 */
export function reorderBlockFor({
  before,
  after,
  movedId,
  currentPhaseId,
  resultsPhaseId,
}: {
  before: readonly string[];
  after: readonly string[];
  movedId: string;
  currentPhaseId: string | null;
  resultsPhaseId: string | null;
}): PhaseReorderBlock | null {
  const isOrderKept =
    before.length === after.length &&
    before.every((phaseId, index) => after[index] === phaseId);
  if (isOrderKept) {
    return null;
  }

  if (resultsPhaseId !== null) {
    if (movedId === resultsPhaseId) {
      return { reason: 'resultsPhase', phaseId: movedId };
    }
    if (after.at(-1) !== resultsPhaseId) {
      return { reason: 'afterResultsPhase', phaseId: movedId, resultsPhaseId };
    }
  }

  if (currentPhaseId === null) {
    return null;
  }

  const currentIndex = before.indexOf(currentPhaseId);
  if (currentIndex === -1) {
    return { reason: 'currentPhaseMissing', phaseId: movedId };
  }

  const isStartedKept = before
    .slice(0, currentIndex + 1)
    .every((phaseId, index) => after[index] === phaseId);
  if (isStartedKept) {
    return null;
  }

  const movedFrom = before.indexOf(movedId);
  if (movedFrom === currentIndex) {
    return { reason: 'currentPhase', phaseId: movedId };
  }
  if (movedFrom !== -1 && movedFrom < currentIndex) {
    return { reason: 'pastPhase', phaseId: movedId };
  }
  return { reason: 'beforeCurrentPhase', phaseId: movedId, currentPhaseId };
}

export function isPhaseDated<Phase extends PhaseDates>(
  phase: Phase,
): phase is Phase & { startDate: string; endDate: string } {
  return (
    phase.startDate !== undefined &&
    phase.endDate !== undefined &&
    !Number.isNaN(Date.parse(phase.startDate)) &&
    !Number.isNaN(Date.parse(phase.endDate))
  );
}

const dayOf = (time: number): number => Math.floor(time / DAY_MS);

// Keeps the stored format: a date-only value stays date-only.
const shiftDate = (original: string, time: number): string => {
  const shifted = new Date(time).toISOString();
  return DATE_ONLY.test(original) ? shifted.slice(0, 10) : shifted;
};
