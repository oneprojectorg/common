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

/** Stands for the develop placeholder where a phase's stored id is expected. */
export const DEVELOP_PLACEHOLDER_ID = 'develop-placeholder';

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

/** Submissions and Results return only for a process that lacks one, such as an older blank process. */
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

/** A Collect phase goes first until a phase has started, as nothing can go before a started phase. */
export function getAddedPhaseIndex({
  phases,
  kind,
  status,
  currentStateId,
}: {
  phases: DecisionPhase[];
  kind: AdminPhaseKind;
  status: ProcessAdminStatus;
  currentStateId: string | null | undefined;
}): number {
  const hasStarted =
    getCurrentPhaseIndex({ status, phases, currentStateId }) !== -1;

  return kind === 'Collect' && !hasStarted ? 0 : getNewPhaseIndex(phases);
}

export function startsWithSubmitPhase(phases: DecisionPhase[]): boolean {
  const first = phases[0];

  return first !== undefined && isSubmitPhase(first);
}

/** Where a new phase goes: at the end, but before a results phase, which stays last. */
export function getNewPhaseIndex(phases: DecisionPhase[]): number {
  return endsWithResults(phases) ? phases.length - 1 : phases.length;
}

export function isPhaseKindBlocked(
  phases: DecisionPhase[],
  kind: AdminPhaseKind,
): boolean {
  return (
    kind === 'Develop' &&
    !hasSubmitPhaseBefore(phases, getNewPhaseIndex(phases))
  );
}

export function getPhaseKindRules(kind: AdminPhaseKind): PhaseRules {
  return getPresetRules(PRESET_BY_KIND[kind]);
}

export function endsWithResults(phases: DecisionPhase[]): boolean {
  const last = phases.at(-1);

  return last !== undefined && getAdminPhaseKind(last) === 'Results';
}

export type PhaseDeleteBlock =
  | {
      reason:
        | 'results'
        | 'onlyPhase'
        | 'started'
        | 'finished'
        | 'lastCollect'
        | 'firstCollect';
    }
  | { reason: 'developSource'; dependents: DecisionPhase[] };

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
    return { reason: 'finished' };
  }
  if (index === phases.length - 1 && endsWithResults(phases)) {
    return { reason: 'results' };
  }
  if (phases.length <= 1) {
    return { reason: 'onlyPhase' };
  }
  if (index <= getCurrentPhaseIndex({ status, phases, currentStateId })) {
    return { reason: 'started' };
  }
  if (isOnlySubmitPhase(phases, index)) {
    return { reason: 'lastCollect' };
  }
  if (
    index === 0 &&
    startsWithSubmitPhase(phases) &&
    !startsWithSubmitPhase(phases.slice(1))
  ) {
    return { reason: 'firstCollect' };
  }
  const dependents = getPhasesLosingSource(phases, index);

  return dependents.length > 0 ? { reason: 'developSource', dependents } : null;
}

export function getPhasesLosingSource(
  phases: DecisionPhase[],
  index: number,
): DecisionPhase[] {
  const deleted = phases[index];
  if (!deleted || !isSubmitPhase(deleted)) {
    return [];
  }
  const remaining = phases.filter((_, phaseIndex) => phaseIndex !== index);

  return remaining.filter(
    (phase, position) =>
      position >= index &&
      isDevelopPhase(phase) &&
      !hasSubmitPhaseBefore(remaining, position),
  );
}

function isOnlySubmitPhase(phases: DecisionPhase[], index: number): boolean {
  const phase = phases[index];

  return (
    phase !== undefined &&
    isSubmitPhase(phase) &&
    phases.filter(isSubmitPhase).length === 1
  );
}

function hasSubmitPhaseBefore(phases: DecisionPhase[], index: number): boolean {
  return phases.slice(0, index).some(isSubmitPhase);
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
