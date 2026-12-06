import { permission } from 'access-zones';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { getPresetRules } from '../getPresetRules';
import { decisionPermission } from '../permissions';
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

  it('names a phase that both reviews and collects a review phase, as the process admin does', () => {
    expect(
      getPhaseInviteePermissions({
        rules: { proposals: { submit: true }, reviews: { submit: true } },
      }),
    ).toEqual({ decisions: permission.READ | decisionPermission.REVIEW });
  });

  it('reads the legacy review flag', () => {
    expect(
      getPhaseInviteePermissions({ rules: { proposals: { review: true } } }),
    ).toEqual({ decisions: permission.READ | decisionPermission.REVIEW });
  });

  it('grants read and at most one action, on the decisions zone only, whatever the rules', () => {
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
    const actions: number[] = [0, ...Object.values(decisionPermission)].filter(
      (bit) => bit !== decisionPermission.INVITE_MEMBERS,
    );

    fc.assert(
      fc.property(fc.option(rules, { nil: undefined }), (generatedRules) => {
        const granted = getPhaseInviteePermissions({ rules: generatedRules });

        expect(Object.keys(granted)).toEqual(['decisions']);
        expect(actions).toContain((granted.decisions ?? 0) & ~permission.READ);
        expect((granted.decisions ?? 0) & permission.READ).toBe(
          permission.READ,
        );
      }),
    );
  });
});
