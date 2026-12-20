import {
  PROJECT_PHASES_MAX_COUNT,
  PROJECT_PHASES_MIN_COUNT,
  PROJECT_PHASE_KINDS,
  type ProjectPhase,
  type ProjectPhaseKind,
} from '@op/common/client';

/** What stops a save before it reaches the server. */
export type ProjectPhasesProblem = 'emptyName' | 'onlyDroppedPhases';

/** A new phase: an in-progress phase with a short generated id. */
export const createProjectPhase = (): ProjectPhase => ({
  id: crypto.randomUUID().slice(0, 8),
  label: '',
  kind: 'in_progress',
});

/**
 * Adds a phase before the phases that end the list, the complete and
 * dropped phases at its end, so it lands among the phases of the work.
 */
export const addProjectPhase = ({
  phases,
  phase,
}: {
  phases: ProjectPhase[];
  phase: ProjectPhase;
}): ProjectPhase[] => {
  let index = phases.length;
  while (index > 0 && isEndingKind(phases[index - 1]?.kind)) {
    index -= 1;
  }

  return [...phases.slice(0, index), phase, ...phases.slice(index)];
};

export const canAddProjectPhase = (phases: ProjectPhase[]) =>
  phases.length < PROJECT_PHASES_MAX_COUNT;

export const canRemoveProjectPhase = (phases: ProjectPhase[]) =>
  phases.length > PROJECT_PHASES_MIN_COUNT;

/** The default list, with its labels translated, to save as text. */
export const getDefaultProjectPhases = (
  getKindLabel: (kind: ProjectPhaseKind) => string,
): ProjectPhase[] =>
  PROJECT_PHASE_KINDS.map((kind) => ({
    id: kind,
    label: getKindLabel(kind),
    kind,
  }));

export const isSameProjectPhases = (
  phases: ProjectPhase[],
  others: ProjectPhase[],
) =>
  phases.length === others.length &&
  phases.every((phase, index) => {
    const other = others[index];
    return (
      other !== undefined &&
      phase.id === other.id &&
      phase.label.trim() === other.label &&
      phase.kind === other.kind
    );
  });

/** The first problem of the list, and the phase it is on, or null. */
export const getProjectPhasesProblem = (
  phases: ProjectPhase[],
): { problem: ProjectPhasesProblem; phaseId?: string } | null => {
  const unnamed = phases.find(({ label }) => label.trim() === '');
  if (unnamed) {
    return { problem: 'emptyName', phaseId: unnamed.id };
  }

  if (phases.every(({ kind }) => kind === 'dropped')) {
    return { problem: 'onlyDroppedPhases' };
  }

  return null;
};

const isEndingKind = (kind?: ProjectPhaseKind) =>
  kind === 'complete' || kind === 'dropped';
