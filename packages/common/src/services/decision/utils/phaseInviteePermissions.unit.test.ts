import { permission } from 'access-zones';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { getPresetRules } from '../getPresetRules';
import {
  PHASE_INVITEE_PERMISSION_MASK,
  decisionPermission,
} from '../permissions';
import type { PhaseRules } from '../schemas/types';
import { getPhaseInviteePermissions } from './phaseInviteePermissions';

describe('getPhaseInviteePermissions', () => {
  it.each([
    ['submissions', decisionPermission.SUBMIT_PROPOSALS],
    ['review', decisionPermission.REVIEW],
    ['develop', decisionPermission.DEVELOP_PROPOSALS],
    ['voting', decisionPermission.VOTE],
  ] as const)(
    'grants read and the action of a %s phase on the decisions zone only',
    (preset, actionBit) => {
      expect(
        getPhaseInviteePermissions({ rules: getPresetRules(preset) }),
      ).toEqual({ decisions: permission.READ | actionBit });
    },
  );

  it('grants read only for a results phase and for a phase with no rules', () => {
    expect(
      getPhaseInviteePermissions({ rules: getPresetRules('results') }),
    ).toEqual({ decisions: permission.READ });
    expect(getPhaseInviteePermissions({})).toEqual({
      decisions: permission.READ,
    });
  });

  it('reads the legacy review flag', () => {
    expect(
      getPhaseInviteePermissions({ rules: { proposals: { review: true } } }),
    ).toEqual({ decisions: permission.READ | decisionPermission.REVIEW });
  });

  it('grants every action the rules turn on, and read with any of them', () => {
    const ACTIONS: {
      turnOn: PhaseRules;
      bit: keyof typeof decisionPermission;
    }[] = [
      { turnOn: { proposals: { submit: true } }, bit: 'SUBMIT_PROPOSALS' },
      { turnOn: { proposals: { develop: true } }, bit: 'DEVELOP_PROPOSALS' },
      { turnOn: { reviews: { submit: true } }, bit: 'REVIEW' },
      { turnOn: { voting: { submit: true } }, bit: 'VOTE' },
    ];

    // Sixteen combinations: each one is checked, none is sampled.
    for (let chosen = 0; chosen < 2 ** ACTIONS.length; chosen++) {
      const turnedOn = ACTIONS.filter(
        (_, index) => (chosen & (1 << index)) !== 0,
      );
      const rules: PhaseRules = {};
      for (const { turnOn } of turnedOn) {
        rules.proposals = { ...rules.proposals, ...turnOn.proposals };
        rules.reviews = { ...rules.reviews, ...turnOn.reviews };
        rules.voting = { ...rules.voting, ...turnOn.voting };
      }

      expect(getPhaseInviteePermissions({ rules })).toEqual({
        decisions: turnedOn.reduce<number>(
          (bits, { bit }) => bits | decisionPermission[bit],
          permission.READ,
        ),
      });
    }
  });

  it('grants read and nothing but phase actions, on the decisions zone only, whatever the rules', () => {
    const flag = fc.boolean();
    const rules = fc.record(
      {
        proposals: fc.record(
          { submit: flag, edit: flag, review: flag, develop: flag },
          { requiredKeys: [] },
        ),
        reviews: fc.record({ submit: flag }, { requiredKeys: [] }),
        voting: fc.record({ submit: flag, edit: flag }, { requiredKeys: [] }),
      },
      { requiredKeys: [] },
    );
    const phaseActions =
      decisionPermission.SUBMIT_PROPOSALS |
      decisionPermission.DEVELOP_PROPOSALS |
      decisionPermission.REVIEW |
      decisionPermission.VOTE;

    fc.assert(
      fc.property(fc.option(rules, { nil: undefined }), (generatedRules) => {
        const granted = getPhaseInviteePermissions({ rules: generatedRules });

        expect(Object.keys(granted)).toEqual(['decisions']);
        expect(
          (granted.decisions ?? 0) & ~(permission.READ | phaseActions),
        ).toBe(0);
        expect((granted.decisions ?? 0) & permission.READ).toBe(
          permission.READ,
        );
      }),
      // The rules take a few thousand shapes, and a run costs microseconds.
      { numRuns: 1000 },
    );
  });

  it('writes no bit the readers of a phase row mask out, and the mask holds no admin or write bit', () => {
    const everyAction = getPhaseInviteePermissions({
      rules: {
        proposals: { submit: true, develop: true },
        reviews: { submit: true },
        voting: { submit: true },
      },
    });

    expect(everyAction.decisions).toBe(PHASE_INVITEE_PERMISSION_MASK);
    expect(
      PHASE_INVITEE_PERMISSION_MASK &
        (permission.ADMIN |
          permission.CREATE |
          permission.UPDATE |
          permission.DELETE |
          decisionPermission.INVITE_MEMBERS),
    ).toBe(0);
  });
});
