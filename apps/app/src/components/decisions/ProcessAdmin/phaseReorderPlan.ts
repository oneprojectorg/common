import type { DecisionPhase } from '@op/api/encoders';
import {
  getStartedPhasesChange,
  isPhaseDated,
  reflowPhaseDates,
} from '@op/common/client';

import { endsWithResults } from './adminPhaseKind';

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
