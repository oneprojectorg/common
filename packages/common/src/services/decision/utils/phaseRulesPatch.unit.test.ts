import { describe, expect, it } from 'vitest';

import { ValidationError } from '../../../utils';
import type { PhaseRules } from '../schemas/types';
import { applyPhaseRulesPatch } from './phaseRulesPatch';

const stored: PhaseRules = {
  proposals: { submit: true, edit: false, defaults: { hidden: true } },
  voting: {
    submit: true,
    maxVotesPerMember: 3,
    enrolment: { attestation: 'I live here', boundary: true },
  },
  reviews: { policy: 'single_reviewer', scope: 'by_category' },
};

describe('applyPhaseRulesPatch', () => {
  it('sets one rule and keeps every other stored rule', () => {
    expect(applyPhaseRulesPatch(stored, { proposals: { edit: true } })).toEqual(
      {
        ...stored,
        proposals: { submit: true, edit: true, defaults: { hidden: true } },
      },
    );
  });

  it('removes a rule sent as null', () => {
    expect(
      applyPhaseRulesPatch(stored, { voting: { maxVotesPerMember: null } }),
    ).toEqual({
      ...stored,
      voting: {
        submit: true,
        enrolment: { attestation: 'I live here', boundary: true },
      },
    });
  });

  it('merges proposal defaults key by key', () => {
    expect(
      applyPhaseRulesPatch(
        { proposals: { defaults: { hidden: true } } },
        { proposals: { submit: true, defaults: {} } },
      ),
    ).toEqual({ proposals: { submit: true, defaults: { hidden: true } } });
  });

  it('sets and removes the enrolment rule whole', () => {
    expect(
      applyPhaseRulesPatch(stored, {
        voting: { enrolment: { attestation: 'I vote here' } },
      })?.voting,
    ).toEqual({
      submit: true,
      maxVotesPerMember: 3,
      enrolment: { attestation: 'I vote here' },
    });
    expect(
      applyPhaseRulesPatch(stored, { voting: { enrolment: null } })?.voting,
    ).toEqual({ submit: true, maxVotesPerMember: 3 });
  });

  it('drops a section sent as null or left empty by removals', () => {
    expect(
      applyPhaseRulesPatch(stored, {
        reviews: null,
        proposals: { defaults: { hidden: null } },
      }),
    ).toEqual({
      proposals: { submit: true, edit: false },
      voting: stored.voting,
    });
    expect(
      applyPhaseRulesPatch(stored, { reviews: { policy: null, scope: null } }),
    ).toEqual({ proposals: stored.proposals, voting: stored.voting });
  });

  it('keeps stored rules the patch does not know', () => {
    expect(
      applyPhaseRulesPatch(
        { legacy: { flag: true }, voting: { submit: true, retired: 1 } },
        { voting: { edit: true } },
      ),
    ).toEqual({
      legacy: { flag: true },
      voting: { submit: true, retired: 1, edit: true },
    });
  });

  it('starts from no rules when none are stored', () => {
    expect(
      applyPhaseRulesPatch(undefined, { results: { display: 'titles' } }),
    ).toEqual({ results: { display: 'titles' } });
  });

  it('returns nothing when the patch changes nothing', () => {
    expect(applyPhaseRulesPatch(undefined, {})).toBeUndefined();
    expect(applyPhaseRulesPatch(stored, { voting: {} })).toBeUndefined();
    expect(
      applyPhaseRulesPatch(stored, { proposals: { submit: true } }),
    ).toBeUndefined();
  });

  it('keeps a section stored empty or null when the patch names no rule in it', () => {
    expect(
      applyPhaseRulesPatch(
        { proposals: { submit: true, defaults: {} } },
        { proposals: { defaults: {} } },
      ),
    ).toBeUndefined();
    expect(
      applyPhaseRulesPatch(
        { proposals: { submit: true, defaults: null } },
        { proposals: { defaults: {} } },
      ),
    ).toBeUndefined();
  });

  it('accepts an advancement change that keeps the stored method', () => {
    expect(
      applyPhaseRulesPatch(
        { advancement: { method: 'date' } },
        { advancement: { endDate: '2026-12-01T00:00:00.000Z' } },
      ),
    ).toEqual({
      advancement: { method: 'date', endDate: '2026-12-01T00:00:00.000Z' },
    });
  });

  it('refuses advancement rules left without a method', () => {
    expect(() =>
      applyPhaseRulesPatch(undefined, {
        advancement: { endDate: '2026-12-01T00:00:00.000Z' },
      }),
    ).toThrow(ValidationError);
    expect(() =>
      applyPhaseRulesPatch(
        { advancement: { method: 'manual', needsApproval: true } },
        { advancement: { method: null } },
      ),
    ).toThrow(ValidationError);
  });
});
