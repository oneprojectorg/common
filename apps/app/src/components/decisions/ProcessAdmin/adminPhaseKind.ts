import type { DecisionPhase } from '@op/api/encoders';
import {
  getPhaseIndex,
  isDevelopPhase,
  isReviewPhase,
  isSubmitPhase,
  isVotingPhase,
} from '@op/common/client';

import type { ProcessAdminStatus } from './processAdminStatus';

const ADD_PHASE_KINDS = [
  'Collect',
  'Review',
  'Develop',
  'Vote',
  'Results',
] as const;

export type AdminPhaseKind = (typeof ADD_PHASE_KINDS)[number];

type PhaseRules = NonNullable<DecisionPhase['rules']>;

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

// A process collects once and reports once; the other kinds can repeat.
export function getAddablePhaseKinds(
  phases: DecisionPhase[],
): AdminPhaseKind[] {
  const collects = phases.some(isSubmitPhase);
  const reports = phases.some(
    (phase) => getAdminPhaseKind(phase) === 'Results',
  );

  return ADD_PHASE_KINDS.filter(
    (kind) =>
      !(kind === 'Collect' && collects) && !(kind === 'Results' && reports),
  );
}

/** On a live process a new phase must land after the current one; a finished process takes none. */
export function canAddPhase({
  status,
  phases,
  currentStateId,
}: {
  status: ProcessAdminStatus;
  phases: DecisionPhase[];
  currentStateId: string | null | undefined;
}): boolean {
  if (status === 'draft') {
    return true;
  }

  return (
    status === 'live' &&
    getPhaseIndex({ phases }, currentStateId ?? '') < getNewPhaseIndex(phases)
  );
}

/** Where a new phase goes: at the end, but before a results phase, which stays last. */
export function getNewPhaseIndex(phases: DecisionPhase[]): number {
  const last = phases.at(-1);

  return last && getAdminPhaseKind(last) === 'Results'
    ? phases.length - 1
    : phases.length;
}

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
