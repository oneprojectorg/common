import {
  PROJECT_PHASES_MAX_COUNT,
  PROJECT_PHASE_KINDS,
  type ProjectPhase,
  type ProjectPhaseKind,
} from '@op/common/client';

/** A phase as the editor shows it: every label is text in the reader's language. */
export type ProjectPhaseDraft = Omit<ProjectPhase, 'label'> & { label: string };

/** Why a phase cannot be removed: every list keeps its first and last phase. */
export type ProjectPhaseLock = 'first' | 'last';

/** A new phase: no name yet, the color of its place, and a short generated id. */
export const createProjectPhase = (): ProjectPhaseDraft => ({
  id: crypto.randomUUID().slice(0, 8),
  label: '',
  color: null,
});

/** Adds a phase before the last one, so the last phase still means done. */
export const addProjectPhase = ({
  phases,
  phase,
}: {
  phases: ProjectPhaseDraft[];
  phase: ProjectPhaseDraft;
}): ProjectPhaseDraft[] => [...phases.slice(0, -1), phase, ...phases.slice(-1)];

export const canAddProjectPhase = (phases: ProjectPhaseDraft[]) =>
  phases.length < PROJECT_PHASES_MAX_COUNT;

/** Whether the phase at `index` is the first or the last. Null when it can be removed. */
export const getProjectPhaseLock = ({
  index,
  phaseCount,
}: {
  index: number;
  phaseCount: number;
}): ProjectPhaseLock | null => {
  if (index === 0) {
    return 'first';
  }

  return index === phaseCount - 1 ? 'last' : null;
};

/** The default list, with its labels translated for the editor. */
export const getDefaultProjectPhases = (
  getKindLabel: (kind: ProjectPhaseKind) => string,
): ProjectPhaseDraft[] =>
  PROJECT_PHASE_KINDS.map((kind) => ({
    id: kind,
    label: getKindLabel(kind),
    color: null,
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
      phase.color === other.color
    );
  });

/** The first phase with no name, which stops a save. Undefined when every phase has one. */
export const getUnnamedProjectPhase = (
  phases: ProjectPhaseDraft[],
): ProjectPhaseDraft | undefined =>
  phases.find(({ label }) => label.trim() === '');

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
  phases.map(({ id, label, color }) => {
    const defaultKind = PROJECT_PHASE_KINDS.find(
      (phaseKind) => phaseKind === id,
    );
    const trimmed = label.trim();

    return {
      id,
      label:
        defaultKind && trimmed === getKindLabel(defaultKind) ? null : trimmed,
      color,
    };
  });
