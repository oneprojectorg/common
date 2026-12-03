import type { DecisionPhase } from '@op/api/encoders';
import {
  type PhaseReorderBlock,
  isPhaseDated,
  reflowPhaseDates,
  reorderBlockFor,
} from '@op/common/client';

import { endsWithResults } from './adminPhaseKind';

export type StoredPhase = DecisionPhase & { id: string };

interface PhaseDateShift {
  phase: StoredPhase;
  from: { startDate: string; endDate: string };
  to: { startDate: string; endDate: string };
}

type PhaseReorderPlan =
  | { kind: 'blocked'; block: PhaseReorderBlock }
  | {
      kind: 'reorder';
      reflowed: StoredPhase[];
      shifts: PhaseDateShift[];
      unchanged: number;
    };

export type PendingReorder = Omit<
  Extract<PhaseReorderPlan, { kind: 'reorder' }>,
  'kind'
> & { moved: StoredPhase; scheduleKey: string; ordered: StoredPhase[] };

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

export function getLockedPhaseIds({
  phases,
  currentStateId,
}: {
  phases: StoredPhase[];
  currentStateId: string | null;
}): Set<string> {
  const currentIndex = phases.findIndex(
    (phase) => phase.phaseId === currentStateId,
  );
  const resultsId = getResultsPhaseId(phases);

  return new Set(
    phases
      .filter((phase, index) => index <= currentIndex || phase.id === resultsId)
      .map((phase) => phase.id),
  );
}

export function planPhaseReorder({
  before,
  after,
  moved,
  currentStateId,
}: {
  before: StoredPhase[];
  after: StoredPhase[];
  moved: StoredPhase;
  currentStateId: string | null;
}): PhaseReorderPlan {
  const beforeIds = before.map((phase) => phase.id);
  const afterIds = after.map((phase) => phase.id);
  const block = reorderBlockFor({
    before: beforeIds,
    after: afterIds,
    movedId: moved.id,
    currentPhaseId:
      currentStateId === null
        ? null
        : (before.find((phase) => phase.phaseId === currentStateId)?.id ??
          currentStateId),
    resultsPhaseId: getResultsPhaseId(before),
  });
  if (block) {
    return { kind: 'blocked', block };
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

function getResultsPhaseId(phases: StoredPhase[]): string | null {
  return endsWithResults(phases) ? (phases.at(-1)?.id ?? null) : null;
}
