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

export interface NewPhase {
  kind: AdminPhaseKind;
  name: string;
}

const UNSAVED_PHASE_ID_PREFIX = 'unsaved-';

export function isUnsavedPhase(phase: Pick<DecisionPhase, 'phaseId'>): boolean {
  return phase.phaseId.startsWith(UNSAVED_PHASE_ID_PREFIX);
}

export function withUnsavedPhases(
  phases: DecisionPhase[],
  unsaved: NewPhase[],
): DecisionPhase[] {
  return insertNewPhases(
    phases,
    unsaved.map(({ kind, name }, offset) => ({
      id: null,
      slug: null,
      phaseId: `${UNSAVED_PHASE_ID_PREFIX}${offset}`,
      name,
      rules: getPhaseKindRules(kind),
    })),
  );
}

export function insertNewPhases(
  phases: DecisionPhase[],
  added: DecisionPhase[],
): DecisionPhase[] {
  if (added.length === 0) {
    return phases;
  }
  const index = getNewPhaseIndex(phases);

  return [...phases.slice(0, index), ...added, ...phases.slice(index)];
}

export function addUnsavedPhase(
  unsaved: NewPhase[],
  phase: NewPhase,
): NewPhase[] {
  const last = unsaved.at(-1);

  return last?.kind === 'Results'
    ? [...unsaved.slice(0, -1), phase, last]
    : [...unsaved, phase];
}
