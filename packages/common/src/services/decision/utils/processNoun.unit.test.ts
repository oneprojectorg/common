import { describe, expect, it } from 'vitest';

import {
  getInstanceProcessNoun,
  getProcessNoun,
  getProcessType,
} from './processNoun';

const submissions = (phaseId: string) => ({
  phaseId,
  rules: { proposals: { submit: true } },
});
const develop = (phaseId: string) => ({
  phaseId,
  rules: { proposals: { develop: true } },
});
const other = (phaseId: string) => ({ phaseId, rules: {} });

// PB with rough ideas, as the wizard saves it: the develop step is a placeholder in front of the vote.
const pbIdeas = {
  templateId: 'composed:pb',
  phases: [
    submissions('submissions'),
    other('review'),
    other('voting'),
    other('results'),
  ],
  developPlaceholder: { beforePhaseId: 'voting' },
};

// PGM with a letter of intent: full applications are a second Submissions phase.
const grantLoi = {
  templateId: 'composed:grant',
  phases: [
    submissions('submissions'),
    other('review'),
    submissions('submissions-2'),
    other('review-2'),
    other('results'),
  ],
};

describe('getProcessNoun', () => {
  it.each([
    ['pb', true, 'intake', 'idea'],
    ['pb', true, 'developed', 'proposal'],
    ['pb', false, 'intake', 'proposal'],
    ['grant', true, 'intake', 'letter'],
    ['grant', true, 'developed', 'application'],
    ['grant', false, 'intake', 'application'],
    ['other', true, 'intake', 'submission'],
    ['other', false, 'developed', 'submission'],
    [null, true, 'intake', 'submission'],
    [null, false, 'intake', 'submission'],
  ] as const)(
    'type %s, development %s, %s stage → %s',
    (type, hasDevelopment, stage, noun) => {
      expect(getProcessNoun({ type, hasDevelopment, stage })).toBe(noun);
    },
  );
});

describe('getProcessType', () => {
  it('reads the type the wizard created the process with', () => {
    expect(getProcessType('composed:pb')).toBe('pb');
    expect(getProcessType('composed:grant')).toBe('grant');
    expect(getProcessType('composed:other')).toBe('other');
  });

  it('is null for a template or an unknown type', () => {
    expect(getProcessType(undefined)).toBeNull();
    expect(getProcessType('8b1d6a1e-template')).toBeNull();
    expect(getProcessType('composed:unknown')).toBeNull();
  });
});

describe('getInstanceProcessNoun', () => {
  it('calls PB rough ideas ideas until the develop step, proposals after', () => {
    expect(getInstanceProcessNoun(pbIdeas)).toBe('idea');
    expect(getInstanceProcessNoun(pbIdeas, 'submissions')).toBe('idea');
    expect(getInstanceProcessNoun(pbIdeas, 'review')).toBe('idea');
    expect(getInstanceProcessNoun(pbIdeas, 'voting')).toBe('proposal');
    expect(getInstanceProcessNoun(pbIdeas, 'results')).toBe('proposal');
  });

  it('treats a real Development phase like the placeholder', () => {
    const instance = {
      templateId: 'composed:pb',
      phases: [submissions('submissions'), develop('develop'), other('vote')],
    };

    expect(getInstanceProcessNoun(instance, 'submissions')).toBe('idea');
    expect(getInstanceProcessNoun(instance, 'develop')).toBe('proposal');
    expect(getInstanceProcessNoun(instance, 'vote')).toBe('proposal');
  });

  it('calls PB complete proposals proposals throughout', () => {
    const instance = {
      templateId: 'composed:pb',
      phases: [submissions('submissions'), other('review'), other('results')],
    };

    expect(getInstanceProcessNoun(instance)).toBe('proposal');
    expect(getInstanceProcessNoun(instance, 'results')).toBe('proposal');
  });

  it('calls PGM letter of intent letters first, applications from full applications on', () => {
    expect(getInstanceProcessNoun(grantLoi)).toBe('letter');
    expect(getInstanceProcessNoun(grantLoi, 'review')).toBe('letter');
    expect(getInstanceProcessNoun(grantLoi, 'submissions-2')).toBe(
      'application',
    );
    expect(getInstanceProcessNoun(grantLoi, 'results')).toBe('application');
  });

  it('calls PGM with one application applications throughout', () => {
    const instance = {
      templateId: 'composed:grant',
      phases: [submissions('submissions'), other('review'), other('results')],
    };

    expect(getInstanceProcessNoun(instance, 'submissions')).toBe('application');
  });

  it('calls everything a submission in Other, with or without development', () => {
    expect(
      getInstanceProcessNoun({ ...pbIdeas, templateId: 'composed:other' }),
    ).toBe('submission');
    expect(
      getInstanceProcessNoun(
        { ...pbIdeas, templateId: 'composed:other' },
        'voting',
      ),
    ).toBe('submission');
  });

  it('calls everything a submission when the process type is unknown', () => {
    expect(getInstanceProcessNoun({ ...pbIdeas, templateId: undefined })).toBe(
      'submission',
    );
  });

  it('ignores a placeholder in front of the first Submissions phase', () => {
    expect(
      getInstanceProcessNoun({
        ...pbIdeas,
        developPlaceholder: { beforePhaseId: 'submissions' },
      }),
    ).toBe('proposal');
  });

  it('falls back to the intake noun for a phase it does not know', () => {
    expect(getInstanceProcessNoun(pbIdeas, 'missing')).toBe('idea');
  });

  it('has no development stage without a Submissions phase', () => {
    expect(
      getInstanceProcessNoun({
        templateId: 'composed:grant',
        phases: [develop('develop'), other('results')],
      }),
    ).toBe('application');
  });
});
