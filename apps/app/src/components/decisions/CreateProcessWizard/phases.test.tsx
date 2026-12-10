import { createTranslator } from 'next-intl';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import english from '@/lib/i18n/dictionaries/en.json';

import { EMPTY_ANSWERS, type WizardAnswers } from './flow';
import {
  PHASE_CAPABILITIES,
  applyGrantDecision,
  composeOtherPhases,
  describeOther,
  phasesFor,
  presetPhases,
  subjectPhrase,
} from './phases';
import {
  DECISION_OPTIONS,
  GRANT_DECISION_OPTIONS,
  SHAPE_QUESTION,
  SUBJECT_META,
} from './questions';

const answers = (patch: Partial<WizardAnswers>): WizardAnswers => ({
  ...EMPTY_ANSWERS,
  ...patch,
});

const t = createTranslator({
  locale: 'en',
  messages: english,
  namespace: 'decisions.createWizard',
});

const markup = (node: ReactNode) => renderToStaticMarkup(<>{node}</>);

const kinds = (input: WizardAnswers) =>
  composeOtherPhases(input).map((phase) => phase.kind);

describe('phasesFor', () => {
  it('builds nothing before a shape is picked', () => {
    expect(phasesFor(answers({ type: 'pb' }))).toEqual([]);
  });

  it('reshapes a grant by who decides', () => {
    expect(
      phasesFor(
        answers({
          type: 'grant',
          shape: 'single',
          grantDecision: 'applicants',
        }),
      ).map((phase) => phase.kind),
    ).toEqual(['submissions', 'voting', 'results']);
  });

  it('ignores a grant decision on a budgeting process', () => {
    expect(
      phasesFor(
        answers({
          type: 'pb',
          shape: 'proposals',
          grantDecision: 'applicants',
        }),
      ),
    ).toEqual(presetPhases('proposals'));
  });

  it('composes the other pathway from its questions', () => {
    expect(
      phasesFor(answers({ type: 'other', cadence: 'ongoing' })),
    ).toHaveLength(1);
  });
});

describe('applyGrantDecision', () => {
  it('leaves a rubric process alone', () => {
    const phases = presetPhases('loi');

    expect(applyGrantDecision(phases, 'rubric')).toBe(phases);
    expect(applyGrantDecision(phases, null)).toBe(phases);
  });

  it('replaces only the last review when the applicants vote', () => {
    const reshaped = applyGrantDecision(presetPhases('loi'), 'applicants');

    expect(reshaped.map((phase) => phase.kind)).toEqual([
      'submissions',
      'review',
      'develop',
      'voting',
      'results',
    ]);
    expect(reshaped[1]?.name).toBe('pickShortlist');
    expect(reshaped[3]?.name).toBe('putVote');
  });

  it('adds a vote after the narrowing review in the hybrid shape', () => {
    const reshaped = applyGrantDecision(presetPhases('single'), 'hybrid');

    expect(reshaped.map((phase) => phase.kind)).toEqual([
      'submissions',
      'review',
      'voting',
      'results',
    ]);
    expect(reshaped[1]?.name).toBe('pickShortlist');
    expect(reshaped[2]?.name).toBe('putVote');
  });

  // Two reviews narrow the field; the second gets its own name.
  it('names the second narrowing review Final review in the letter-of-intent hybrid shape', () => {
    const reshaped = applyGrantDecision(presetPhases('loi'), 'hybrid');

    expect(reshaped.map((phase) => phase.name)).toEqual([
      'collectLettersIntent',
      'pickShortlist',
      'developApplications',
      'finalReview',
      'putVote',
      'shareResults',
    ]);
  });
});

describe('every grantmaking and budgeting process', () => {
  const grantDecisions = [
    null,
    ...GRANT_DECISION_OPTIONS.map((option) => option.key),
  ];
  const cases = (['grant', 'pb'] as const).flatMap((type) =>
    SHAPE_QUESTION[type].options.flatMap((shape) =>
      (type === 'grant' ? grantDecisions : [null]).map(
        (grantDecision) => [type, shape.key, grantDecision] as const,
      ),
    ),
  );

  it.each(cases)('%s %s decided by %s', (type, shape, grantDecision) => {
    const phases = phasesFor(answers({ type, shape, grantDecision }));
    const phaseNames = phases.map((phase) => phase.name);

    expect(phases.length).toBeGreaterThan(1);
    expect(phases.at(-1)?.kind).toBe('results');

    expect(new Set(phaseNames).size).toBe(phaseNames.length);
    // A second round of submissions is a Development step.
    expect(
      phases.filter((phase) => phase.kind === 'submissions').length,
    ).toBeLessThanOrEqual(1);
  });
});

describe('composeOtherPhases', () => {
  it('maps an always-open process to a single open-ended intake', () => {
    const phases = composeOtherPhases(
      answers({
        subject: 'ideas',
        cadence: 'ongoing',
        decision: 'agree',
      }),
    );

    expect(phases).toHaveLength(1);
    expect(phases[0]?.kind).toBe('submissions');
    expect(phases[0]?.name).toBe('collectSubmissions');
  });

  it('skips the intake when nothing is submitted', () => {
    expect(
      kinds(
        answers({ cadence: 'timeline', submits: 'none', decision: 'vote' }),
      ),
    ).toEqual(['voting', 'results']);
  });

  it('adds a develop step only for rough ideas', () => {
    expect(
      kinds(
        answers({ cadence: 'timeline', submits: 'rough', decision: 'vote' }),
      ),
    ).toEqual(['submissions', 'develop', 'voting', 'results']);

    expect(
      kinds(
        answers({
          cadence: 'timeline',
          submits: 'proposals',
          decision: 'vote',
        }),
      ),
    ).toEqual(['submissions', 'voting', 'results']);
  });

  it('orders a review-then-vote process review, develop, vote', () => {
    expect(
      kinds(
        answers({ cadence: 'timeline', submits: 'rough', decision: 'both' }),
      ),
    ).toEqual(['submissions', 'review', 'develop', 'voting', 'results']);
  });

  it('narrows rough ideas down before the smaller group decides on the fuller versions', () => {
    const phases = composeOtherPhases(
      answers({ cadence: 'timeline', submits: 'rough', decision: 'review' }),
    );

    expect(phases.map((phase) => phase.kind)).toEqual([
      'submissions',
      'review',
      'develop',
      'review',
      'results',
    ]);
    expect(phases[1]?.name).toBe('pickShortlist');
    expect(phases[3]?.name).toBe('reviewDecide');
  });

  it('leaves out voting when a smaller group decides', () => {
    expect(
      kinds(
        answers({
          cadence: 'timeline',
          submits: 'applications',
          decision: 'review',
        }),
      ),
    ).toEqual(['submissions', 'review', 'results']);
  });

  it('names the intake Submissions, whatever comes in', () => {
    const intake = (submits: WizardAnswers['submits']) =>
      composeOtherPhases(
        answers({ cadence: 'timeline', submits, decision: 'vote' }),
      )[0]?.name;

    expect(intake('applications')).toBe('collectSubmissions');
    expect(intake('rough')).toBe('collectSubmissions');
    expect(intake('nominations')).toBe('collectSubmissions');
  });

  it('names the vote the same, whatever is decided on', () => {
    const vote = (subject: WizardAnswers['subject']) =>
      composeOtherPhases(
        answers({ subject, cadence: 'timeline', decision: 'vote' }),
      ).find((phase) => phase.kind === 'voting')?.name;

    expect(vote('people')).toBe('putVote');
    expect(vote('funding')).toBe('putVote');
  });
});

describe('PHASE_CAPABILITIES', () => {
  it('lists three features for every kind of phase', () => {
    for (const capabilities of Object.values(PHASE_CAPABILITIES)) {
      expect(capabilities).toHaveLength(3);
    }
  });
});

describe('subjectPhrase', () => {
  it('names the subject', () => {
    expect(subjectPhrase(answers({ subject: 'funding' }), t)).toBe(
      english.decisions.createWizard.subjectFundingNoun,
    );
  });

  it('speaks something else in the user’s own words', () => {
    expect(
      subjectPhrase(
        answers({ subject: 'else', subjectText: '  A new logo ' }),
        t,
      ),
    ).toBe('A new logo');
  });

  it('falls back to the generic noun with nothing picked or written', () => {
    expect(subjectPhrase(EMPTY_ANSWERS, t)).toBe(
      english.decisions.createWizard.subjectElseNoun,
    );
    expect(
      subjectPhrase(answers({ subject: 'else', subjectText: '  ' }), t),
    ).toBe(english.decisions.createWizard.subjectElseNoun);
  });
});

describe('describeOther', () => {
  it('recaps an always-open process', () => {
    expect(
      markup(
        describeOther(answers({ subject: 'funding', cadence: 'ongoing' }), t),
      ),
    ).toMatch(/^Deciding on <bdi>funding<\/bdi>, always open/);
  });

  it('recaps a process with a timeline, filling every slot', () => {
    const recap = markup(
      describeOther(
        answers({
          subject: 'funding',
          cadence: 'timeline',
          submits: 'proposals',
          decision: 'vote',
        }),
        t,
      ),
    );

    expect(recap).toMatch(
      /^Deciding on <bdi>funding<\/bdi>, start to finish: /,
    );
    expect(recap).not.toMatch(/[{}]/);
  });

  it('isolates the user’s own words from the sentence around them', () => {
    expect(
      markup(
        describeOther(
          answers({
            subject: 'else',
            subjectText: 'مكان جديد!',
            cadence: 'ongoing',
          }),
          t,
        ),
      ),
    ).toContain('<bdi>مكان جديد!</bdi>');
  });
});

describe('every process the other questions compose', () => {
  const cases = (['timeline', 'ongoing'] as const).flatMap((cadence) =>
    (['funding', 'ideas', 'people', 'else'] as const).flatMap((subject) =>
      SUBJECT_META[subject].submitOptions.flatMap((submits) =>
        DECISION_OPTIONS.map(
          (decision) => [cadence, subject, submits.key, decision.key] as const,
        ),
      ),
    ),
  );

  it.each(cases)(
    '%s, %s, %s, decided by %s',
    (cadence, subject, submits, decision) => {
      const input = answers({
        type: 'other',
        subject,
        subjectText: subject === 'else' ? 'A new logo' : '',
        cadence,
        submits,
        decision,
      });
      const phases = phasesFor(input);
      const phaseNames = phases.map((phase) => phase.name);

      expect(phases.length).toBeGreaterThan(0);
      expect(new Set(phaseNames).size).toBe(phaseNames.length);
      expect(markup(describeOther(input, t))).not.toMatch(/[{}]/);
    },
  );
});
