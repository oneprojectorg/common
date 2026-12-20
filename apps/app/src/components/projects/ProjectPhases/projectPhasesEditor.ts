import {
  PROJECT_PHASES_MAX_COUNT,
  PROJECT_PHASES_MIN_COUNT,
  PROJECT_PHASE_KINDS,
  type ProjectPhase,
  type ProjectPhaseKind,
} from '@op/common/client';

/** What stops a save before it reaches the server. */
export type ProjectPhasesProblem = 'emptyName' | 'onlyDroppedPhases';

/** A phase as the editor shows it: every label is text in the reader's language. */
export type ProjectPhaseDraft = Omit<ProjectPhase, 'label'> & { label: string };

/** A new phase: an in-progress phase with a short generated id. */
export const createProjectPhase = (): ProjectPhaseDraft => ({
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
  phases: ProjectPhaseDraft[];
  phase: ProjectPhaseDraft;
}): ProjectPhaseDraft[] => {
  let index = phases.length;
  while (index > 0 && isEndingKind(phases[index - 1]?.kind)) {
    index -= 1;
  }

  return [...phases.slice(0, index), phase, ...phases.slice(index)];
};

export const canAddProjectPhase = (phases: ProjectPhaseDraft[]) =>
  phases.length < PROJECT_PHASES_MAX_COUNT;

export const canRemoveProjectPhase = (phases: ProjectPhaseDraft[]) =>
  phases.length > PROJECT_PHASES_MIN_COUNT;

/** The default list, with its labels translated for the editor. */
export const getDefaultProjectPhases = (
  getKindLabel: (kind: ProjectPhaseKind) => string,
): ProjectPhaseDraft[] =>
  PROJECT_PHASE_KINDS.map((kind) => ({
    id: kind,
    label: getKindLabel(kind),
    kind,
  }));

export const isSameProjectPhases = (
  phases: ProjectPhaseDraft[],
  others: ProjectPhaseDraft[],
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
  phases: ProjectPhaseDraft[],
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

/**
 * The list to save. A default phase that still shows its translated label is
 * saved with no label, so every reader sees it in their own language.
 */
export const toSavedProjectPhases = ({
  phases,
  getKindLabel,
}: {
  phases: ProjectPhaseDraft[];
  getKindLabel: (kind: ProjectPhaseKind) => string;
}): ProjectPhase[] =>
  phases.map(({ id, label, kind }) => {
    const defaultKind = PROJECT_PHASE_KINDS.find(
      (phaseKind) => phaseKind === id,
    );
    const trimmed = label.trim();

    return {
      id,
      label:
        defaultKind && trimmed === getKindLabel(defaultKind) ? null : trimmed,
      kind,
    };
  });

const isEndingKind = (kind?: ProjectPhaseKind) =>
  kind === 'complete' || kind === 'dropped';
