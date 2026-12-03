import { getStartedPhasesChange, isOrderKept } from './phaseOrder';

/**
 * Whether a phase's end day belongs to the phase. Inclusive: the next phase
 * starts the day after. Exclusive: it starts on that end day.
 */
export const PHASE_END_DAY_IS_INCLUSIVE = true;

const NEXT_PHASE_GAP_DAYS = PHASE_END_DAY_IS_INCLUSIVE ? 1 : 0;
const MILLISECONDS_PER_DAY = 86_400_000;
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
 * A phase without both dates takes no time and is left as it is.
 */
export function reflowPhaseDates<Phase extends PhaseDates>({
  phases,
  keepLeading = 0,
}: {
  phases: readonly Phase[];
  keepLeading?: number;
}): Phase[] {
  const kept = phases.slice(0, keepLeading);
  const moving = phases.slice(keepLeading).map((phase) => ({
    phase,
    times: parsePhaseDates(phase),
  }));
  const movingStarts = moving.flatMap(({ times }) =>
    times ? [dayOf(times.start)] : [],
  );

  if (movingStarts.length === 0) {
    return [...phases];
  }

  const keptNextDays = kept.flatMap((phase) => {
    const times = parsePhaseDates(phase);
    return times ? [dayOf(times.end) + NEXT_PHASE_GAP_DAYS] : [];
  });
  let cursor = Math.max(Math.min(...movingStarts), ...keptNextDays);

  const reflowed = moving.map(({ phase, times }) => {
    if (!times) {
      return phase;
    }

    const shift = (cursor - dayOf(times.start)) * MILLISECONDS_PER_DAY;
    cursor = Math.max(dayOf(times.end + shift), cursor) + NEXT_PHASE_GAP_DAYS;

    if (shift === 0) {
      return phase;
    }

    return {
      ...phase,
      startDate: shiftDate(times.startDate, times.start + shift),
      endDate: shiftDate(times.endDate, times.end + shift),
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
  if (isOrderKept({ before, after })) {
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

  const change = getStartedPhasesChange({ before, after, currentPhaseId });
  if (change === 'kept' || currentPhaseId === null) {
    return null;
  }
  if (change === 'currentPhaseMissing') {
    return { reason: 'currentPhaseMissing', phaseId: movedId };
  }

  const currentIndex = before.indexOf(currentPhaseId);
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
  return parsePhaseDates(phase) !== null;
}

function parsePhaseDates({ startDate, endDate }: PhaseDates): {
  startDate: string;
  endDate: string;
  start: number;
  end: number;
} | null {
  if (startDate === undefined || endDate === undefined) {
    return null;
  }
  const start = Date.parse(startDate);
  const end = Date.parse(endDate);
  if (Number.isNaN(start) || Number.isNaN(end)) {
    return null;
  }
  return { startDate, endDate, start, end };
}

const dayOf = (time: number): number => Math.floor(time / MILLISECONDS_PER_DAY);

const shiftDate = (original: string, time: number): string => {
  const shifted = new Date(time).toISOString();
  return DATE_ONLY.test(original) ? shifted.slice(0, 10) : shifted;
};
