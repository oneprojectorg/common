import { describe, expect, it } from 'vitest';

import {
  type AdminPhaseKind,
  getAdminPhaseKind,
  getAddablePhaseKinds,
  getNewPhaseIndex,
  getPhaseKindRules,
  isPhaseKindBlocked,
} from './adminPhaseKind';

const phase = { id: 'row-1', slug: 'a1b2c3d4', phaseId: 'phase-1' };

const phasesOf = (...kinds: AdminPhaseKind[]) =>
  kinds.map((kind, index) => ({
    ...phase,
    id: `row-${index}`,
    phaseId: `phase-${index}`,
    rules: getPhaseKindRules(kind),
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
  it.each<AdminPhaseKind>(['Collect', 'Review', 'Develop', 'Vote', 'Results'])(
    'writes capabilities that read back as %s',
    (kind) => {
      expect(
        getAdminPhaseKind({ ...phase, rules: getPhaseKindRules(kind) }),
      ).toBe(kind);
    },
  );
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

  it('drops collecting and results once the process has them', () => {
    expect(
      getAddablePhaseKinds(phasesOf('Collect', 'Review', 'Vote', 'Results')),
    ).toEqual(['Review', 'Develop', 'Vote']);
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
  });
});
