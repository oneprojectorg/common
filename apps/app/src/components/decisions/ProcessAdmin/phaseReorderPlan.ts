import type { DecisionPhase } from '@op/api/encoders';
import {
  getStartedPhasesChange,
  isPhaseDated,
  reflowPhaseDates,
} from '@op/common/client';

import { endsWithResults, getAdminPhaseKind } from './adminPhaseKind';

export type StoredPhase = DecisionPhase & { id: string };

interface PhaseDateShift {
  phase: StoredPhase;
  from: { startDate: string; endDate: string };
  to: { startDate: string; endDate: string };
}

type PhaseReorderPlan =
  | { kind: 'currentPhaseMissing' }
  | {
      kind: 'reorder';
      reflowed: StoredPhase[];
      shifts: PhaseDateShift[];
      unchanged: number;
    };

export type PendingReorder = Omit<
  Extract<PhaseReorderPlan, { kind: 'reorder' }>,
  'kind'
> & {
  moved: StoredPhase;
  scheduleKey: string;
  ordered: StoredPhase[];
  /** The develop placeholder's new anchor. Omit when it keeps its anchor. */
  developPlaceholderBeforePhaseId?: string;
};

export function getScheduleKey({
  phases,
  currentStateId,
}: {
  phases: StoredPhase[];
  currentStateId: string | null;
}): string {
  return JSON.stringify([
    currentStateId,
    phases.map(({ id, startDate, endDate }) => [id, startDate, endDate]),
  ]);
}

export function isEveryPhaseStored(
  phases: DecisionPhase[],
): phases is StoredPhase[] {
  return phases.every((phase) => phase.id !== null);
}

export function planPhaseReorder({
  before,
  after,
  currentStateId,
}: {
  before: StoredPhase[];
  after: StoredPhase[];
  currentStateId: string | null;
}): PhaseReorderPlan {
  const beforeIds = before.map((phase) => phase.phaseId);
  const afterIds = after.map((phase) => phase.phaseId);
  const change = getStartedPhasesChange({
    before: beforeIds,
    after: afterIds,
    currentPhaseId: currentStateId,
  });
  if (change === 'currentPhaseMissing') {
    return { kind: change };
  }

  const keepLeading = afterIds.findIndex(
    (id, index) => beforeIds[index] !== id,
  );
  const reflowed = reflowPhaseDates({
    phases: after,
    keepLeading: keepLeading === -1 ? after.length : keepLeading,
  });

  return {
    kind: 'reorder',
    reflowed,
    ...getDateShifts({ before: after, after: reflowed }),
  };
}

function getDateShifts({
  before,
  after,
}: {
  before: StoredPhase[];
  after: StoredPhase[];
}): { shifts: PhaseDateShift[]; unchanged: number } {
  const shifts: PhaseDateShift[] = [];
  let unchanged = 0;

  after.forEach((phase, index) => {
    const was = before[index];
    if (!was || !isPhaseDated(was) || !isPhaseDated(phase)) {
      return;
    }
    if (was.startDate === phase.startDate && was.endDate === phase.endDate) {
      unchanged += 1;
      return;
    }
    shifts.push({
      phase,
      from: { startDate: was.startDate, endDate: was.endDate },
      to: { startDate: phase.startDate, endDate: phase.endDate },
    });
  });

  return { shifts, unchanged };
}

export function getResultsPhaseId(phases: StoredPhase[]): string | null {
  return endsWithResults(phases) ? (phases.at(-1)?.phaseId ?? null) : null;
}

/** A process opens with its Submissions phase, so that phase stays first the way Results stays last. */
export function getOpeningSubmissionsPhaseId(
  phases: StoredPhase[],
): string | null {
  const first = phases[0];
  return first && getAdminPhaseKind(first) === 'Collect' ? first.phaseId : null;
}

/**
 * The phase the develop placeholder goes in front of, given how many movable
 * phases are above it. It needs a phase before and after it, so it moves to
 * the nearest such slot; null when the rail has no such slot.
 */
export function getDevelopPlaceholderAnchor({
  phasesAbove,
  movable,
  hasLeading,
  trailingPhaseId,
}: {
  phasesAbove: number;
  movable: StoredPhase[];
  /** Whether locked phases sit above the movable ones. */
  hasLeading: boolean;
  /** The first locked phase below the movable ones, if any. */
  trailingPhaseId: string | null;
}): string | null {
  const first = hasLeading ? 0 : 1;
  const last = trailingPhaseId === null ? movable.length - 1 : movable.length;
  if (first > last) {
    return null;
  }

  const slot = Math.min(Math.max(phasesAbove, first), last);

  return movable[slot]?.phaseId ?? trailingPhaseId;
}
