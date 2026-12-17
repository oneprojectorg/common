import { describe, expect, it } from 'vitest';

import {
  type AdminPhaseKind,
  canAddPhase,
  getAddedPhaseIndex,
  getAdminPhaseKind,
  getAddablePhaseKinds,
  getNewPhaseIndex,
  getPhaseDeleteBlock,
  getPhasesLosingSource,
  getPhaseKindRules,
  isPastPhase,
  isPhaseKindBlocked,
  startsWithSubmitPhase,
} from './adminPhaseKind';
import type { ProcessAdminStatus } from './processAdminStatus';

const phase = { id: 'row-1', slug: 'a1b2c3d4', phaseId: 'phase-1' };

const CAPABILITY_OF = {
  Collect: { proposals: { submit: true } },
  Review: { reviews: { submit: true } },
  Develop: { proposals: { develop: true } },
  Vote: { voting: { submit: true } },
  Results: {},
} satisfies Record<AdminPhaseKind, object>;

const phasesOf = (...kinds: AdminPhaseKind[]) =>
  kinds.map((kind, index) => ({
    ...phase,
    id: `row-${index}`,
    phaseId: `phase-${index}`,
    rules: CAPABILITY_OF[kind],
  }));

describe('getAdminPhaseKind', () => {
  it.each([
    [{ reviews: { submit: true } }, 'Review'],
    [{ proposals: { review: true } }, 'Review'],
    [{ reviews: { submit: true }, proposals: { submit: true } }, 'Review'],
    [{ proposals: { submit: true } }, 'Collect'],
    [{ proposals: { develop: true } }, 'Develop'],
    [{ voting: { submit: true } }, 'Vote'],
    [{ proposals: { develop: true }, voting: { submit: true } }, 'Vote'],
    [{}, 'Results'],
  ])('reads the kind from the capabilities %j', (rules, kind) => {
    expect(getAdminPhaseKind({ ...phase, rules })).toBe(kind);
  });
});

describe('getPhaseKindRules', () => {
  const manual = { method: 'manual' };

  it.each<[AdminPhaseKind, object]>([
    [
      'Collect',
      {
        proposals: { submit: true, edit: true },
        voting: { submit: false },
        advancement: manual,
      },
    ],
    [
      'Review',
      {
        proposals: { submit: false },
        reviews: { submit: true },
        voting: { submit: false },
        advancement: manual,
      },
    ],
    [
      'Develop',
      {
        proposals: { submit: false, develop: true, edit: true },
        voting: { submit: false },
        advancement: manual,
      },
    ],
    [
      'Vote',
      {
        proposals: { submit: false },
        voting: { submit: true },
        advancement: manual,
      },
    ],
    [
      'Results',
      {
        proposals: { submit: false },
        voting: { submit: false },
        advancement: manual,
      },
    ],
  ])(
    'writes the shared preset for %s, which reads back as it',
    (kind, rules) => {
      expect(getPhaseKindRules(kind)).toEqual(rules);
      expect(getAdminPhaseKind({ ...phase, rules })).toBe(kind);
    },
  );

  it('hands out a deep copy, so changing one phase leaves the preset alone', () => {
    const first = getPhaseKindRules('Collect');
    const second = getPhaseKindRules('Collect');

    expect(first).not.toBe(second);
    expect(first.proposals).not.toBe(second.proposals);
  });
});

describe('getAddablePhaseKinds', () => {
  it.each<[string, AdminPhaseKind[], AdminPhaseKind[]]>([
    [
      'Submissions to Results',
      ['Collect', 'Results'],
      ['Review', 'Develop', 'Vote'],
    ],
    ['no phases', [], ['Collect', 'Review', 'Develop', 'Vote', 'Results']],
    [
      'no Submissions',
      ['Vote', 'Results'],
      ['Collect', 'Review', 'Develop', 'Vote'],
    ],
    [
      'no Results at the end',
      ['Collect', 'Vote'],
      ['Review', 'Develop', 'Vote', 'Results'],
    ],
  ])('offers what a process with %s lacks', (_, kinds, addable) => {
    expect(getAddablePhaseKinds(phasesOf(...kinds))).toEqual(addable);
  });

  it('counts a reviewing phase that also takes proposals as collecting', () => {
    const mixed = {
      ...phase,
      rules: { reviews: { submit: true }, proposals: { submit: true } },
    };

    expect(getAddablePhaseKinds([mixed])).not.toContain('Collect');
    expect(isPhaseKindBlocked([mixed], 'Develop')).toBe(false);
  });
});

describe('isPhaseKindBlocked', () => {
  it('blocks Develop until a collecting phase exists', () => {
    expect(isPhaseKindBlocked(phasesOf('Review'), 'Develop')).toBe(true);
    expect(isPhaseKindBlocked(phasesOf('Collect'), 'Develop')).toBe(false);
  });

  it('never blocks the other kinds', () => {
    expect(isPhaseKindBlocked([], 'Review')).toBe(false);
    expect(isPhaseKindBlocked([], 'Collect')).toBe(false);
  });
});

describe('getAddedPhaseIndex', () => {
  const indexOf = (
    kind: AdminPhaseKind,
    status: ProcessAdminStatus,
    currentStateId: string | null,
  ) =>
    getAddedPhaseIndex({
      phases: phasesOf('Review', 'Vote', 'Results'),
      kind,
      status,
      currentStateId,
    });

  it('puts a Collect phase first on a draft', () => {
    expect(indexOf('Collect', 'draft', 'phase-0')).toBe(0);
  });

  it('puts a Collect phase first on a live process with no current phase', () => {
    expect(indexOf('Collect', 'live', null)).toBe(0);
  });

  it('adds a Collect phase after the started phases of a live process', () => {
    expect(indexOf('Collect', 'live', 'phase-0')).toBe(2);
  });

  it('puts every other kind where getNewPhaseIndex does', () => {
    expect(indexOf('Review', 'draft', null)).toBe(2);
  });
});

describe('startsWithSubmitPhase', () => {
  it('reads only the first phase', () => {
    expect(startsWithSubmitPhase([])).toBe(false);
    expect(startsWithSubmitPhase(phasesOf('Collect', 'Review'))).toBe(true);
    expect(startsWithSubmitPhase(phasesOf('Review', 'Collect'))).toBe(false);
  });

  it('counts a phase that both collects and develops', () => {
    expect(
      startsWithSubmitPhase([
        { ...phase, rules: { proposals: { submit: true, develop: true } } },
      ]),
    ).toBe(true);
  });
});

describe('getNewPhaseIndex', () => {
  it('appends at the end', () => {
    expect(getNewPhaseIndex([])).toBe(0);
    expect(getNewPhaseIndex(phasesOf('Collect', 'Vote'))).toBe(2);
  });

  it('goes in before a closing results phase, so results stays last', () => {
    expect(getNewPhaseIndex(phasesOf('Collect', 'Vote', 'Results'))).toBe(2);
    expect(getNewPhaseIndex(phasesOf('Results'))).toBe(0);
  });

  it('appends after a results phase that is not last', () => {
    expect(getNewPhaseIndex(phasesOf('Results', 'Vote'))).toBe(2);
  });
});

describe('canAddPhase', () => {
  const collectThenResults = phasesOf('Collect', 'Results');

  it('always takes an add on a draft', () => {
    expect(
      canAddPhase({
        status: 'draft',
        phases: collectThenResults,
        currentStateId: 'phase-1',
      }),
    ).toBe(true);
  });

  it.each([
    [
      'the current phase is before a closing results phase',
      collectThenResults,
      'phase-0',
    ],
    ['there is no current phase', collectThenResults, null],
    [
      'the current phase is last and not results',
      phasesOf('Collect', 'Vote'),
      'phase-1',
    ],
  ])(
    'takes an add on a live process when %s',
    (_case, phases, currentStateId) => {
      expect(canAddPhase({ status: 'live', phases, currentStateId })).toBe(
        true,
      );
    },
  );

  it('takes no add on a live process whose results phase is running', () => {
    expect(
      canAddPhase({
        status: 'live',
        phases: collectThenResults,
        currentStateId: 'phase-1',
      }),
    ).toBe(false);
  });

  it.each(['completed', 'cancelled'] as const)(
    'takes no add on a %s process',
    (status) => {
      expect(canAddPhase({ status, phases: [], currentStateId: null })).toBe(
        false,
      );
    },
  );
});

describe('getPhaseDeleteBlock', () => {
  const phases = phasesOf('Collect', 'Review', 'Vote', 'Results');

  const blocksOf = (
    status: ProcessAdminStatus,
    currentStateId: string | null,
    list = phases,
  ) =>
    list.map(
      (_, index) =>
        getPhaseDeleteBlock({ status, phases: list, index, currentStateId })
          ?.reason ?? null,
    );

  it('lets a draft delete any phase but its results phase and its only submission phase', () => {
    expect(blocksOf('draft', 'phase-0')).toEqual([
      'onlyCollect',
      null,
      null,
      'results',
    ]);
  });

  it('keeps every phase up to the current one on a live process', () => {
    expect(blocksOf('live', 'phase-1')).toEqual([
      'started',
      'started',
      null,
      'results',
    ]);
  });

  it('keeps every phase when the current phase is missing', () => {
    expect(blocksOf('live', 'gone')).toEqual([
      'started',
      'started',
      'started',
      'results',
    ]);
  });

  it('protects only a results phase that ends the process', () => {
    expect(
      blocksOf('draft', null, phasesOf('Collect', 'Results', 'Results')),
    ).toEqual(['onlyCollect', null, 'results']);
    expect(blocksOf('draft', null, phasesOf('Results'))).toEqual(['results']);
  });

  it.each<ProcessAdminStatus>(['completed', 'cancelled'])(
    'keeps every phase of a %s process',
    (status) => {
      expect(blocksOf(status, 'phase-0')).toEqual(Array(4).fill('finished'));
    },
  );

  it('lets a live process with no current phase delete any phase but its results phase and its only submission phase', () => {
    expect(blocksOf('live', null)).toEqual([
      'onlyCollect',
      null,
      null,
      'results',
    ]);
  });

  it('keeps the only submission phase of the process', () => {
    expect(
      blocksOf('draft', null, phasesOf('Collect', 'Develop', 'Results')),
    ).toEqual(['onlyCollect', null, 'results']);
    expect(
      blocksOf('draft', null, phasesOf('Review', 'Collect', 'Vote')),
    ).toEqual([null, 'onlyCollect', null]);
  });

  it('keeps a first submission phase that another kind of phase would replace', () => {
    expect(
      blocksOf(
        'draft',
        null,
        phasesOf('Collect', 'Review', 'Collect', 'Results'),
      ),
    ).toEqual(['firstCollect', null, null, 'results']);
  });

  it('lets a first submission phase go when another one takes its place', () => {
    expect(
      blocksOf('draft', null, phasesOf('Collect', 'Collect', 'Results')),
    ).toEqual([null, null, 'results']);
  });

  it('keeps the only one of several submission phases that comes before a Develop phase', () => {
    expect(
      blocksOf(
        'draft',
        null,
        phasesOf('Review', 'Collect', 'Develop', 'Collect', 'Results'),
      ),
    ).toEqual([null, 'developSource', null, null, 'results']);
  });

  it('lets a submission phase go while another one still comes before Develop', () => {
    expect(
      blocksOf(
        'draft',
        null,
        phasesOf('Collect', 'Review', 'Collect', 'Develop', 'Results'),
      ),
    ).toEqual(['firstCollect', null, null, null, 'results']);
  });

  it('keeps a submission phase that a phase both collecting and developing relies on', () => {
    const mixed = phasesOf('Collect', 'Develop', 'Results').map((each) =>
      each.phaseId === 'phase-1'
        ? { ...each, rules: { proposals: { submit: true, develop: true } } }
        : each,
    );

    expect(blocksOf('draft', null, mixed)).toEqual([
      'developSource',
      null,
      'results',
    ]);
  });

  it('does not block other deletes for a Develop phase that already had no source', () => {
    expect(
      blocksOf('draft', null, phasesOf('Develop', 'Review', 'Results')),
    ).toEqual([null, null, 'results']);
  });

  it('lets a submission phase after the only Develop phase go', () => {
    expect(
      blocksOf(
        'draft',
        null,
        phasesOf('Develop', 'Collect', 'Collect', 'Results'),
      ),
    ).toEqual([null, null, null, 'results']);
  });

  it('reports a reached phase as started before its Develop dependency', () => {
    expect(
      blocksOf('live', 'phase-0', phasesOf('Collect', 'Develop', 'Results')),
    ).toEqual(['started', null, 'results']);
  });

  it('keeps the only phase', () => {
    expect(blocksOf('draft', null, phasesOf('Collect'))).toEqual(['onlyPhase']);
  });
});

describe('getPhasesLosingSource', () => {
  it('lists every Develop phase the delete would leave without proposals', () => {
    const phases = phasesOf('Collect', 'Develop', 'Develop', 'Results');

    expect(
      getPhasesLosingSource(phases, 0).map((dependent) => dependent.phaseId),
    ).toEqual(['phase-1', 'phase-2']);
    expect(getPhasesLosingSource(phases, 1)).toEqual([]);
  });

  it('hands the delete block the Develop phases it protects', () => {
    const phases = phasesOf(
      'Review',
      'Collect',
      'Develop',
      'Collect',
      'Results',
    );

    expect(
      getPhaseDeleteBlock({
        status: 'draft',
        phases,
        index: 1,
        currentStateId: null,
      }),
    ).toEqual({ reason: 'developSource', dependents: [phases[2]] });
  });
});

describe('isPastPhase', () => {
  const phases = phasesOf('Collect', 'Review', 'Vote');

  const pastOf = (status: ProcessAdminStatus, currentStateId: string | null) =>
    phases.map((_, index) =>
      isPastPhase({ status, phases, index, currentStateId }),
    );

  it.each<ProcessAdminStatus>(['live', 'completed', 'cancelled'])(
    'locks only the phases before the current one on a %s process',
    (status) => {
      expect(pastOf(status, 'phase-1')).toEqual([true, false, false]);
    },
  );

  it('locks nothing on a draft or before a current phase is set', () => {
    expect(pastOf('draft', 'phase-1')).toEqual([false, false, false]);
    expect(pastOf('draft', 'gone')).toEqual([false, false, false]);
    expect(pastOf('live', null)).toEqual([false, false, false]);
  });

  it('locks every phase when the current phase is missing', () => {
    expect(pastOf('live', 'gone')).toEqual([true, true, true]);
  });
});
