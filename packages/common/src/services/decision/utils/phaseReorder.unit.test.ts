import { describe, expect, it } from 'vitest';

import {
  isPhaseDated,
  reflowPhaseDates,
  reorderBlockFor,
} from './phaseReorder';

const at = (date: string) => `${date}T12:00:00.000Z`;

const collect = {
  id: 'collect',
  startDate: at('2026-03-01'),
  endDate: at('2026-03-10'),
};
const review = {
  id: 'review',
  startDate: at('2026-03-11'),
  endDate: at('2026-03-15'),
};
const vote = {
  id: 'vote',
  startDate: at('2026-03-16'),
  endDate: at('2026-03-30'),
};
const results = {
  id: 'results',
  startDate: at('2026-03-31'),
  endDate: at('2026-03-31'),
};

describe('reflowPhaseDates', () => {
  it('keeps each phase length and starts each the day after the one before ends', () => {
    expect(
      reflowPhaseDates({ phases: [collect, vote, review, results] }),
    ).toEqual([
      collect,
      { id: 'vote', startDate: at('2026-03-11'), endDate: at('2026-03-25') },
      { id: 'review', startDate: at('2026-03-26'), endDate: at('2026-03-30') },
      results,
    ]);
  });

  it('starts from the earliest start, whatever phase now comes first', () => {
    const [first] = reflowPhaseDates({ phases: [review, collect] });

    expect(first).toEqual({
      id: 'review',
      startDate: at('2026-03-01'),
      endDate: at('2026-03-05'),
    });
  });

  it('returns the same phase object when its dates do not change', () => {
    const reflowed = reflowPhaseDates({ phases: [collect, vote, review] });

    expect(reflowed[0]).toBe(collect);
  });

  it('leaves undated phases where they are and gives them no time', () => {
    const draft = { id: 'draft' };
    const startOnly = { id: 'startOnly', startDate: at('2026-01-01') };

    expect(
      reflowPhaseDates({ phases: [collect, vote, draft, startOnly, review] }),
    ).toEqual([
      collect,
      { id: 'vote', startDate: at('2026-03-11'), endDate: at('2026-03-25') },
      draft,
      startOnly,
      { id: 'review', startDate: at('2026-03-26'), endDate: at('2026-03-30') },
    ]);
  });

  it('closes a gap between the phases it moves', () => {
    const later = {
      id: 'later',
      startDate: at('2026-04-10'),
      endDate: at('2026-04-11'),
    };

    expect(reflowPhaseDates({ phases: [collect, later] })).toEqual([
      collect,
      { id: 'later', startDate: at('2026-03-11'), endDate: at('2026-03-12') },
    ]);
  });

  it('starts from the moved phases when the kept ones have no dates', () => {
    expect(
      reflowPhaseDates({
        phases: [{ id: 'draft' }, vote, review],
        keepLeading: 1,
      }),
    ).toEqual([
      { id: 'draft' },
      { id: 'vote', startDate: at('2026-03-11'), endDate: at('2026-03-25') },
      { id: 'review', startDate: at('2026-03-26'), endDate: at('2026-03-30') },
    ]);
  });

  it('shifts an offset timestamp by UTC days and writes it in UTC, across months', () => {
    const offset = {
      id: 'offset',
      startDate: '2026-02-27T23:30:00-05:00',
      endDate: '2026-03-02T23:30:00-05:00',
    };
    const anchor = {
      id: 'anchor',
      startDate: at('2026-02-20'),
      endDate: at('2026-02-25'),
    };

    expect(reflowPhaseDates({ phases: [anchor, offset] })).toEqual([
      anchor,
      {
        id: 'offset',
        startDate: '2026-02-26T04:30:00.000Z',
        endDate: '2026-03-01T04:30:00.000Z',
      },
    ]);
  });

  it('returns the phases unchanged when none has dates', () => {
    const phases = [{ id: 'a' }, { id: 'b' }];

    expect(reflowPhaseDates({ phases })).toEqual(phases);
  });

  it('keeps the dates of the leading phases, gaps included', () => {
    const gapped = {
      ...review,
      startDate: at('2026-03-20'),
      endDate: at('2026-03-24'),
    };
    const later = {
      id: 'later',
      startDate: at('2026-04-01'),
      endDate: at('2026-04-02'),
    };

    expect(
      reflowPhaseDates({ phases: [collect, gapped, later], keepLeading: 2 }),
    ).toEqual([collect, gapped, later]);
  });

  it('starts the moved phases no earlier than the day after the kept ones end', () => {
    const overlapping = {
      id: 'overlap',
      startDate: at('2026-03-05'),
      endDate: at('2026-03-06'),
    };

    expect(
      reflowPhaseDates({ phases: [collect, overlapping], keepLeading: 1 }),
    ).toEqual([
      collect,
      { id: 'overlap', startDate: at('2026-03-11'), endDate: at('2026-03-12') },
    ]);
  });

  it('keeps the time of day and date-only format of each stored value', () => {
    const midnight = {
      id: 'a',
      startDate: '2026-03-01T05:00:00.000Z',
      endDate: '2026-03-03T05:00:00.000Z',
    };
    const dateOnly = {
      id: 'b',
      startDate: '2026-02-01',
      endDate: '2026-02-02',
    };

    expect(reflowPhaseDates({ phases: [midnight, dateOnly] })).toEqual([
      {
        id: 'a',
        startDate: '2026-02-01T05:00:00.000Z',
        endDate: '2026-02-03T05:00:00.000Z',
      },
      { id: 'b', startDate: '2026-02-04', endDate: '2026-02-05' },
    ]);
  });

  it('does not run the schedule backwards for a phase that ends before it starts', () => {
    const inverted = {
      id: 'inverted',
      startDate: at('2026-03-10'),
      endDate: at('2026-03-08'),
    };

    const [, next] = reflowPhaseDates({ phases: [inverted, review] });

    expect(next?.startDate).toBe(at('2026-03-11'));
  });

  it('skips a phase whose dates do not parse', () => {
    const broken = { id: 'broken', startDate: 'soon', endDate: 'later' };

    expect(reflowPhaseDates({ phases: [broken, review] })).toEqual([
      broken,
      review,
    ]);
  });
});

describe('isPhaseDated', () => {
  it('needs both dates, and both must parse', () => {
    expect(isPhaseDated(collect)).toBe(true);
    expect(isPhaseDated({ startDate: at('2026-03-01') })).toBe(false);
    expect(isPhaseDated({ startDate: 'x', endDate: 'y' })).toBe(false);
  });
});

describe('reorderBlockFor', () => {
  const before = ['collect', 'review', 'vote', 'develop', 'results'];

  it.each([
    {
      case: 'allows an unchanged order',
      after: before,
      movedId: 'collect',
      currentPhaseId: 'vote',
      expected: null,
    },
    {
      case: 'allows any move on a draft except past the results phase',
      after: ['vote', 'collect', 'review', 'develop', 'results'],
      movedId: 'vote',
      currentPhaseId: null,
      expected: null,
    },
    {
      case: 'refuses moving the results phase',
      after: ['collect', 'review', 'vote', 'results', 'develop'],
      movedId: 'results',
      currentPhaseId: null,
      expected: { reason: 'resultsPhase', phaseId: 'results' },
    },
    {
      case: 'refuses dropping a phase after the results phase',
      after: ['collect', 'review', 'vote', 'results', 'develop'],
      movedId: 'develop',
      currentPhaseId: null,
      expected: {
        reason: 'afterResultsPhase',
        phaseId: 'develop',
        resultsPhaseId: 'results',
      },
    },
    {
      case: 'allows a move after the current phase on a live process',
      after: ['collect', 'review', 'develop', 'vote', 'results'],
      movedId: 'develop',
      currentPhaseId: 'review',
      expected: null,
    },
    {
      case: 'refuses moving the current phase',
      after: ['collect', 'vote', 'review', 'develop', 'results'],
      movedId: 'review',
      currentPhaseId: 'review',
      expected: { reason: 'currentPhase', phaseId: 'review' },
    },
    {
      case: 'refuses moving a past phase',
      after: ['review', 'vote', 'collect', 'develop', 'results'],
      movedId: 'collect',
      currentPhaseId: 'vote',
      expected: { reason: 'pastPhase', phaseId: 'collect' },
    },
    {
      case: 'refuses dropping a phase at or before the current phase',
      after: ['collect', 'develop', 'review', 'vote', 'results'],
      movedId: 'develop',
      currentPhaseId: 'review',
      expected: {
        reason: 'beforeCurrentPhase',
        phaseId: 'develop',
        currentPhaseId: 'review',
      },
    },
    {
      case: 'fails closed when the current phase is not in the order',
      after: ['collect', 'review', 'develop', 'vote', 'results'],
      movedId: 'develop',
      currentPhaseId: 'gone',
      expected: { reason: 'currentPhaseMissing', phaseId: 'develop' },
    },
  ])('$case', ({ after, movedId, currentPhaseId, expected }) => {
    expect(
      reorderBlockFor({
        before,
        after,
        movedId,
        currentPhaseId,
        resultsPhaseId: 'results',
      }),
    ).toEqual(expected);
  });

  it('works without a results phase', () => {
    expect(
      reorderBlockFor({
        before: ['a', 'b', 'c'],
        after: ['a', 'c', 'b'],
        movedId: 'c',
        currentPhaseId: 'a',
        resultsPhaseId: null,
      }),
    ).toBeNull();
  });
});
