import type { DecisionPhase } from '@op/api/encoders';
import {
  isDevelopPhase,
  isReviewPhase,
  isSubmitPhase,
  isVotingPhase,
} from '@op/common/client';

export type AdminPhaseKind =
  | 'Collect'
  | 'Review'
  | 'Develop'
  | 'Vote'
  | 'Results';

type PhaseRules = NonNullable<DecisionPhase['rules']>;

const ADD_PHASE_KINDS: AdminPhaseKind[] = [
  'Collect',
  'Review',
  'Develop',
  'Vote',
  'Results',
];

// A process collects once and reports once; the other kinds can repeat.
const SINGLE_PHASE_KINDS: AdminPhaseKind[] = ['Collect', 'Results'];

const PRESET_RULES: Record<AdminPhaseKind, PhaseRules> = {
  Collect: { proposals: { submit: true } },
  Review: { reviews: { submit: true } },
  Develop: { proposals: { develop: true } },
  Vote: { voting: { submit: true } },
  Results: {},
};

export function getAdminPhaseKind(phase: DecisionPhase): AdminPhaseKind {
  if (isReviewPhase(phase)) {
    return 'Review';
  }
  if (isSubmitPhase(phase)) {
    return 'Collect';
  }
  if (isDevelopPhase(phase)) {
    return 'Develop';
  }
  if (isVotingPhase(phase)) {
    return 'Vote';
  }
  return 'Results';
}

/** The kinds the add-phase menu offers: every kind but a single-use one the process already has. */
export function getAddablePhaseKinds(
  phases: DecisionPhase[],
): AdminPhaseKind[] {
  const present = new Set(phases.map(getAdminPhaseKind));
  if (phases.some(isSubmitPhase)) {
    present.add('Collect');
  }

  return ADD_PHASE_KINDS.filter(
    (kind) => !(SINGLE_PHASE_KINDS.includes(kind) && present.has(kind)),
  );
}

/** Develop works on what a collecting phase took in, so it waits for one. */
export function isPhaseKindBlocked(
  phases: DecisionPhase[],
  kind: AdminPhaseKind,
): boolean {
  return kind === 'Develop' && !phases.some(isSubmitPhase);
}

/** The capabilities a kind's preset writes; the kind itself is never stored. */
export function getPhaseKindRules(kind: AdminPhaseKind): PhaseRules {
  return PRESET_RULES[kind];
}
