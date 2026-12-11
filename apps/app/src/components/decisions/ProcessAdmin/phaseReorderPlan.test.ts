import { describe, expect, it } from 'vitest';

import {
  type StoredPhase,
  getOpeningSubmissionsPhaseId,
  getResultsPhaseId,
  getScheduleKey,
  planPhaseReorder,
} from './phaseReorderPlan';

const at = (date: string) => `${date}T12:00:00.000Z`;

const collect: StoredPhase = {
  id: 'row-collect',
  slug: 'aaaa1111',
  phaseId: 'collect',
  name: 'Collect',
  startDate: at('2026-03-01'),
  endDate: at('2026-03-10'),
  rules: { proposals: { submit: true } },
};
const review: StoredPhase = {
  id: 'row-review',
  slug: 'bbbb2222',
  phaseId: 'review',
  name: 'Review',
  startDate: at('2026-03-11'),
  endDate: at('2026-03-15'),
  rules: { reviews: { submit: true } },
};
const vote: StoredPhase = {
  id: 'row-vote',
  slug: 'cccc3333',
  phaseId: 'vote',
  name: 'Vote',
  startDate: at('2026-03-16'),
  endDate: at('2026-03-30'),
  rules: { voting: { submit: true } },
};
const results: StoredPhase = {
  id: 'row-results',
  slug: 'dddd4444',
  phaseId: 'results',
  name: 'Results',
  startDate: at('2026-03-31'),
  endDate: at('2026-03-31'),
};
const phases = [collect, review, vote, results];

const withoutDates = (phase: StoredPhase): StoredPhase => ({
  ...phase,
  startDate: undefined,
  endDate: undefined,
});

describe('getResultsPhaseId', () => {
  it('names a last results phase by its phase id', () => {
    expect(getResultsPhaseId(phases)).toBe('results');
    expect(getResultsPhaseId([collect, review])).toBeNull();
  });
});

describe('getScheduleKey', () => {
  const key = getScheduleKey({ phases, currentStateId: 'collect' });

  it('stays the same for phases with the same order and dates', () => {
    expect(
      getScheduleKey({
        phases: phases.map((phase) => ({ ...phase })),
        currentStateId: 'collect',
      }),
    ).toBe(key);
  });

  it('changes when a date, the order or the current phase changes', () => {
    expect(
      getScheduleKey({
        phases: [
          { ...collect, endDate: at('2026-03-09') },
          review,
          vote,
          results,
        ],
        currentStateId: 'collect',
      }),
    ).not.toBe(key);
    expect(
      getScheduleKey({
        phases: [collect, vote, review, results],
        currentStateId: 'collect',
      }),
    ).not.toBe(key);
    expect(getScheduleKey({ phases, currentStateId: 'review' })).not.toBe(key);
  });
});

describe('planPhaseReorder', () => {
  it('refuses a move while the current phase is missing', () => {
    expect(
      planPhaseReorder({
        before: phases,
        after: [collect, vote, review, results],
        currentStateId: 'gone',
      }),
    ).toEqual({ kind: 'currentPhaseMissing' });
  });

  it('finds the current phase by its phase id, not its row id', () => {
    expect(
      planPhaseReorder({
        before: phases,
        after: [collect, vote, review, results],
        currentStateId: 'collect',
      }).kind,
    ).toBe('reorder');
  });

  it('reorders undated phases with no date shifts', () => {
    const first = withoutDates(collect);
    const second = withoutDates(review);
    const third = withoutDates(vote);
    const after = [second, first, third];

    expect(
      planPhaseReorder({
        before: [first, second, third],
        after,
        currentStateId: null,
      }),
    ).toEqual({ kind: 'reorder', reflowed: after, shifts: [], unchanged: 0 });
  });

  it('lists the dated phases whose dates move and counts the rest', () => {
    const plan = planPhaseReorder({
      before: phases,
      after: [collect, vote, review, results],
      currentStateId: null,
    });

    expect(plan.kind).toBe('reorder');
    if (plan.kind !== 'reorder') {
      return;
    }
    expect(
      plan.shifts.map(({ phase, from, to }) => [phase.id, from, to]),
    ).toEqual([
      [
        'row-vote',
        { startDate: at('2026-03-16'), endDate: at('2026-03-30') },
        { startDate: at('2026-03-11'), endDate: at('2026-03-25') },
      ],
      [
        'row-review',
        { startDate: at('2026-03-11'), endDate: at('2026-03-15') },
        { startDate: at('2026-03-26'), endDate: at('2026-03-30') },
      ],
    ]);
    expect(plan.unchanged).toBe(2);
    expect(plan.reflowed.map((phase) => phase.id)).toEqual([
      'row-collect',
      'row-vote',
      'row-review',
      'row-results',
    ]);
  });
});

describe('getOpeningSubmissionsPhaseId', () => {
  it('pins a Submissions phase that opens the process', () => {
    expect(getOpeningSubmissionsPhaseId([collect, review, results])).toBe(
      'collect',
    );
  });

  it('pins nothing when the process opens with another kind', () => {
    expect(getOpeningSubmissionsPhaseId([review, collect, results])).toBeNull();
  });

  it('pins nothing on a process with no phases', () => {
    expect(getOpeningSubmissionsPhaseId([])).toBeNull();
  });
});
