import type { DecisionPhase } from '@op/api/encoders';
import {
  type PhaseRulesPreset,
  getPhaseIndex,
  getPresetRules,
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
  const unsourced = getUnsourcedDevelopPhaseIds(phases);
  const remaining = phases.filter((_, other) => other !== index);

  return getUnsourcedDevelopPhaseIds(remaining).some(
    (phaseId) => !unsourced.includes(phaseId),
  )
    ? 'developSource'
    : null;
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

function getUnsourcedDevelopPhaseIds(phases: DecisionPhase[]): string[] {
  let hasSubmitPhase = false;
  const unsourced: string[] = [];
  for (const phase of phases) {
    if (isDevelopPhase(phase) && !hasSubmitPhase) {
      unsourced.push(phase.phaseId);
    }
    if (isSubmitPhase(phase)) {
      hasSubmitPhase = true;
    }
  }

  return unsourced;
}
