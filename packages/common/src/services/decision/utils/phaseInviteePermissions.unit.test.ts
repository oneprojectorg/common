import { permission } from 'access-zones';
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
});
