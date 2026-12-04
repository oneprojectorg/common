import type { DecisionPhase } from '@op/api/encoders';
import {
  type PhaseRulesPreset,
  getPhaseIndex,
  getPresetRules,
  getPreviousPhases,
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

const PRESET_BY_KIND: Record<AdminPhaseKind, PhaseRulesPreset> = {
  Collect: 'submissions',
  Review: 'review',
  Develop: 'develop',
  Vote: 'voting',
  Results: 'results',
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

export function getAddablePhaseKinds(
  phases: DecisionPhase[],
): AdminPhaseKind[] {
  const collects = phases.some(isSubmitPhase);
  const reports = endsWithResults(phases);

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
  return endsWithResults(phases) ? phases.length - 1 : phases.length;
}

export function isPhaseKindBlocked(
  phases: DecisionPhase[],
  kind: AdminPhaseKind,
): boolean {
  return kind === 'Develop' && !phases.some(isSubmitPhase);
}

export function getPhaseKindRules(kind: AdminPhaseKind): PhaseRules {
  return getPresetRules(PRESET_BY_KIND[kind]);
}

export function endsWithResults(phases: DecisionPhase[]): boolean {
  const last = phases.at(-1);

  return last !== undefined && getAdminPhaseKind(last) === 'Results';
}

export type PhaseDeleteBlock =
  | 'results'
  | 'onlyPhase'
  | 'started'
  | 'finished'
  | 'developSource';

export function getPhaseDeleteBlock({
  status,
  phases,
  index,
  currentStateId,
}: {
  status: ProcessAdminStatus;
  phases: DecisionPhase[];
  index: number;
  currentStateId: string | null | undefined;
}): PhaseDeleteBlock | null {
  if (status !== 'draft' && status !== 'live') {
    return 'finished';
  }
  if (index === phases.length - 1 && endsWithResults(phases)) {
    return 'results';
  }
  if (phases.length <= 1) {
    return 'onlyPhase';
  }
  if (index <= getCurrentPhaseIndex({ status, phases, currentStateId })) {
    return 'started';
  }

  return getPhasesLosingSource(phases, index).length > 0
    ? 'developSource'
    : null;
}

export function getPhasesLosingSource(
  phases: DecisionPhase[],
  index: number,
): DecisionPhase[] {
  const unsourced = getUnsourcedDevelopPhases(phases).map(
    (phase) => phase.phaseId,
  );
  const remaining = phases.filter((_, phaseIndex) => phaseIndex !== index);

  return getUnsourcedDevelopPhases(remaining).filter(
    (phase) => !unsourced.includes(phase.phaseId),
  );
}

export function isPastPhase({
  status,
  phases,
  index,
  currentStateId,
}: {
  status: ProcessAdminStatus;
  phases: DecisionPhase[];
  index: number;
  currentStateId: string | null | undefined;
}): boolean {
  return index < getCurrentPhaseIndex({ status, phases, currentStateId });
}

/** -1 before the process starts; a current phase missing from the list counts as past every phase. */
function getCurrentPhaseIndex({
  status,
  phases,
  currentStateId,
}: {
  status: ProcessAdminStatus;
  phases: DecisionPhase[];
  currentStateId: string | null | undefined;
}): number {
  if (status === 'draft' || !currentStateId) {
    return -1;
  }
  const currentIndex = getPhaseIndex({ phases }, currentStateId);

  return currentIndex === -1 ? phases.length : currentIndex;
}

function getUnsourcedDevelopPhases(phases: DecisionPhase[]): DecisionPhase[] {
  return phases.filter(
    (phase) =>
      isDevelopPhase(phase) &&
      !getPreviousPhases({ phases }, phase.phaseId).some(isSubmitPhase),
  );
}
