import { describe, expect, it } from 'vitest';

import {
  type AdminPhaseKind,
  type NewPhase,
  addUnsavedPhase,
  canAddPhase,
  getAdminPhaseKind,
  getAddablePhaseKinds,
  getNewPhaseIndex,
  getPhaseKindRules,
  isPhaseKindBlocked,
  withUnsavedPhases,
} from './adminPhaseKind';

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
  it('offers every kind on an empty process', () => {
    expect(getAddablePhaseKinds([])).toEqual([
      'Collect',
      'Review',
      'Develop',
      'Vote',
      'Results',
    ]);
  });

  it('drops collecting once the process collects', () => {
    expect(getAddablePhaseKinds(phasesOf('Collect', 'Vote'))).toEqual([
      'Review',
      'Develop',
      'Vote',
      'Results',
    ]);
  });

  it('drops results once the process reports', () => {
    expect(getAddablePhaseKinds(phasesOf('Vote', 'Results'))).toEqual([
      'Collect',
      'Review',
      'Develop',
      'Vote',
    ]);
  });

  it('still offers results when only a phase before the last has no capabilities', () => {
    expect(getAddablePhaseKinds(phasesOf('Results', 'Vote'))).toContain(
      'Results',
    );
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

describe('unsaved phases', () => {
  it('shows them before a results phase, which stays last', () => {
    const shown = withUnsavedPhases(phasesOf('Collect', 'Results'), [
      { kind: 'Vote', name: 'Vote' },
    ]);

    expect(shown.map(({ name, id }) => [name ?? null, id])).toEqual([
      [null, 'row-0'],
      ['Vote', null],
      [null, 'row-1'],
    ]);
    expect(shown[1]?.rules).toEqual(getPhaseKindRules('Vote'));
  });

  it('adds before an unsaved results phase', () => {
    const results: NewPhase = { kind: 'Results', name: 'Results' };
    const vote: NewPhase = { kind: 'Vote', name: 'Vote' };

    expect(addUnsavedPhase([results], vote)).toEqual([vote, results]);
    expect(addUnsavedPhase([vote], results)).toEqual([vote, results]);
  });
});
