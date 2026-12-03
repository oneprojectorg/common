import { getPhaseIndex } from './phaseOrder';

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
 * The phases a reorder leaves in place: every phase up to the current one has
 * started, and a results phase stays last. A draft passes `currentPhaseId:
 * null`. A current phase missing from `phases` locks none before it.
 */
export function getLockedPhaseIds({
  phases,
  currentPhaseId,
  resultsPhaseId,
}: {
  phases: readonly { phaseId: string }[];
  currentPhaseId: string | null;
  resultsPhaseId: string | null;
}): Set<string> {
  const currentIndex =
    currentPhaseId === null ? -1 : getPhaseIndex({ phases }, currentPhaseId);

  return new Set(
    phases
      .filter(
        ({ phaseId }, index) =>
          index <= currentIndex || phaseId === resultsPhaseId,
      )
      .map(({ phaseId }) => phaseId),
  );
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
