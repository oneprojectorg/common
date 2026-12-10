// The phases each set of answers maps to: hand-written lists for a named shape, the grant transform, and what the other pathway composes from its questions. Read by the mapping step.
import { type ReactNode, createElement } from 'react';

import type { TranslateFn } from '@/lib/i18n';

import { subjectMeta } from './questions';
import type {
  CapabilityKey,
  Decision,
  GrantDecision,
  PhaseKind,
  ShapeKey,
  SubmitKey,
  WizardAnswers,
  WizardCopyKey,
  WizardPhase,
} from './types';

export function phasesFor(answers: WizardAnswers): WizardPhase[] {
  const { type, shape, grantDecision } = answers;

  if (type === 'other') {
    return composeOtherPhases(answers);
  }

  if (type === 'grant') {
    return applyGrantDecision(presetPhases(shape), grantDecision);
  }

  return presetPhases(shape);
}

/** What each kind of phase offers, the same in every process type. */
export const PHASE_CAPABILITIES: Record<PhaseKind, CapabilityKey[]> = {
  submissions: ['setYourOwnQuestions', 'coWriteSubmissions', 'turnOnComments'],
  review: ['buildScoringRubric', 'assignReviews', 'trackReviewProgress'],
  develop: ['extendOriginalForm', 'startLinkedProposals', 'carryOverReviews'],
  voting: ['chooseHowPeopleVote', 'setBudgetLimits', 'keepVotesAnonymous'],
  results: ['publishOutcome', 'notifyParticipants', 'shareSummaryPage'],
};

const SHORTLIST: WizardPhase = { name: 'pickShortlist', kind: 'review' };

// A second narrowing step, after an earlier shortlist, needs a name of its own.
const FINAL_REVIEW: WizardPhase = { name: 'finalReview', kind: 'review' };

const VOTE: WizardPhase = { name: 'putVote', kind: 'voting' };

const RESULTS: WizardPhase = { name: 'shareResults', kind: 'results' };

const FUNDING_DECISIONS: WizardPhase = {
  name: 'chooseWhosFunded',
  kind: 'review',
};

const PRESETS: Record<ShapeKey, WizardPhase[]> = {
  ideas: [
    { name: 'collectIdeas', kind: 'submissions' },
    SHORTLIST,
    { name: 'buildProposals', kind: 'develop' },
    VOTE,
    RESULTS,
  ],

  proposals: [
    { name: 'collectProposals', kind: 'submissions' },
    { name: 'screenProposals', kind: 'review' },
    VOTE,
    RESULTS,
  ],

  loi: [
    { name: 'collectLettersIntent', kind: 'submissions' },
    SHORTLIST,
    // A process has one Submissions phase: full applications are developed from the letters.
    { name: 'developApplications', kind: 'develop' },
    FUNDING_DECISIONS,
    RESULTS,
  ],

  single: [
    { name: 'collectApplications', kind: 'submissions' },
    FUNDING_DECISIONS,
    RESULTS,
  ],
};

export const presetPhases = (shape: ShapeKey | null): WizardPhase[] =>
  shape ? PRESETS[shape] : [];

/** Only the last review changes: an earlier one picks who advances, whoever decides. */
export function applyGrantDecision(
  phases: WizardPhase[],
  decision: GrantDecision | null,
): WizardPhase[] {
  if (!decision || decision === 'rubric') {
    return phases;
  }

  const lastReview = phases.map((p) => p.kind).lastIndexOf('review');

  if (lastReview === -1) {
    return phases;
  }

  if (decision === 'applicants') {
    return phases.map((p, i) => (i === lastReview ? VOTE : p));
  }

  const hasShortlist = phases.slice(0, lastReview).includes(SHORTLIST);

  return [
    ...phases.slice(0, lastReview),
    hasShortlist ? FINAL_REVIEW : SHORTLIST,
    VOTE,
    ...phases.slice(lastReview + 1),
  ];
}

const INTAKE_RECAP: Record<SubmitKey, WizardCopyKey> = {
  applications: 'recapIntakeApplications',
  proposals: 'recapIntakeWritten',
  rough: 'recapIntakeRough',
  nominations: 'recapIntakeNominations',
  none: 'recapIntakeNone',
};

const DECISION_RECAP: Record<Decision, WizardCopyKey> = {
  vote: 'recapDecisionVote',
  review: 'recapDecisionReview',
  both: 'recapDecisionBoth',
  agree: 'recapDecisionAgree',
};

/** The other pathway's noun is always "submission", whatever comes in. */
const OTHER_INTAKE: WizardPhase = {
  name: 'collectSubmissions',
  kind: 'submissions',
};

export function composeOtherPhases(answers: WizardAnswers): WizardPhase[] {
  const submits = answers.submits ?? 'none';

  if (answers.cadence === 'ongoing') {
    return [OTHER_INTAKE];
  }

  const decision = answers.decision ?? 'vote';
  const phases: WizardPhase[] = [];

  if (submits !== 'none') {
    phases.push(OTHER_INTAKE);
  }

  if (decision === 'both' || (decision === 'review' && submits === 'rough')) {
    phases.push(SHORTLIST);
  }

  if (submits === 'rough') {
    phases.push({
      name: 'workThemUp',
      kind: 'develop',
    });
  }

  if (decision === 'review') {
    phases.push({ name: 'reviewDecide', kind: 'review' });
  }

  if (decision === 'vote' || decision === 'both') {
    phases.push(VOTE);
  }

  phases.push(RESULTS);

  return phases;
}

export function subjectPhrase(
  { subject, subjectText }: WizardAnswers,
  t: TranslateFn<'decisions.createWizard'>,
): string {
  const words = subjectText.trim();

  return subject === 'else' && words ? words : t(subjectMeta(subject).noun);
}

export function describeOther(
  answers: WizardAnswers,
  t: TranslateFn<'decisions.createWizard'>,
): ReactNode {
  const subject = subjectPhrase(answers, t);
  const bdi = (chunks: ReactNode) => createElement('bdi', null, chunks);

  if (answers.cadence === 'ongoing') {
    return t.rich('recapOngoing', { subject, bdi });
  }

  return t.rich('recapTimeline', {
    subject,
    bdi,
    intake: t(INTAKE_RECAP[answers.submits ?? 'none']),
    call: t(DECISION_RECAP[answers.decision ?? 'vote']),
  });
}
