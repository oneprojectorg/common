import { logger } from '@op/logging';

import { CommonError } from '../../utils';
import { isRecord } from '../../utils/isRecord';
import {
  ARCHIVED_PROJECT_STATUS,
  DROPPED_PROJECT_STATUS,
  ON_HOLD_PROJECT_STATUS,
  PROJECT_PHASES_MIN_COUNT,
  PROJECT_PHASE_KINDS,
  RESERVED_PROJECT_STATUSES,
  type ProjectPhase,
  type ProjectPhaseStatus,
  type ProjectStatus,
  getProjectPhaseKind,
  projectPhaseColorSchema,
  projectPhasesSchema,
} from './schemas';

/** The phases of a process that stores none, whose labels the client translates. */
export const DEFAULT_PROJECT_PHASES: ProjectPhase[] = PROJECT_PHASE_KINDS.map(
  (id) => ({ id, label: null, color: null }),
);

/**
 * The phase list a process stores in `config.projectPhases`. Null when it
 * stores none. A list stored before kinds were derived is read without its
 * `kind`s and without its dropped phases, which are now the `dropped`
 * status; a list left with too few phases, or that does not parse, is read
 * as none.
 */
export const parseStoredProjectPhases = (
  instanceData: unknown,
): ProjectPhase[] | null => {
  if (!isRecord(instanceData) || !isRecord(instanceData.config)) {
    return null;
  }

  const stored = instanceData.config.projectPhases;

  if (stored === undefined) {
    return null;
  }

  if (!Array.isArray(stored)) {
    logger.error('Stored project phases are not a list');
    return null;
  }

  const phases = stored.filter(isRecord).flatMap((phase) =>
    isOldDroppedPhase(phase)
      ? []
      : [
          {
            id: phase.id,
            label: phase.label,
            color: projectPhaseColorSchema.safeParse(phase.color).data ?? null,
          },
        ],
  );

  if (phases.length < PROJECT_PHASES_MIN_COUNT) {
    return null;
  }

  const parsed = projectPhasesSchema.safeParse(phases);

  if (!parsed.success) {
    logger.error('Stored project phases do not parse', {
      error: parsed.error,
    });
    return null;
  }

  return parsed.data;
};

/** The stored list, or the default list, each phase with its kind. */
export const resolveProjectPhases = (
  stored: ProjectPhase[] | null,
): ProjectPhaseStatus[] => {
  const phases = stored ?? DEFAULT_PROJECT_PHASES;

  return phases.map((phase, index) => ({
    ...phase,
    kind: getProjectPhaseKind({ index, phaseCount: phases.length }),
  }));
};

/**
 * A stored status id with its label, kind and color. A default id that the
 * list left out keeps its own kind. Any other id outside the list is a phase
 * of an old list whose kind was dropped, so it is the `dropped` status.
 */
export const resolveProjectStatus = ({
  phases,
  statusId,
}: {
  phases: ProjectPhaseStatus[];
  statusId: string;
}): ProjectStatus => {
  if (statusId === ARCHIVED_PROJECT_STATUS) {
    return reservedProjectStatus(ARCHIVED_PROJECT_STATUS);
  }

  const phase = phases.find(({ id }) => id === statusId);

  if (phase) {
    return phase;
  }

  const defaultKind = PROJECT_PHASE_KINDS.find((kind) => kind === statusId);

  if (defaultKind) {
    return { id: statusId, label: null, kind: defaultKind, color: null };
  }

  if (statusId === ON_HOLD_PROJECT_STATUS) {
    throw new CommonError('A hold is not a status of its own');
  }

  return reservedProjectStatus(DROPPED_PROJECT_STATUS);
};

/**
 * A project's status and hold from the status id of its latest row and its
 * phase id. A project on hold has the status of its phase.
 */
export const resolveProjectState = ({
  phases,
  statusId,
  phaseId,
}: {
  phases: ProjectPhaseStatus[];
  statusId: string;
  phaseId: string;
}): { status: ProjectStatus; onHold: boolean } => {
  const onHold = statusId === ON_HOLD_PROJECT_STATUS;

  return {
    status: resolveProjectStatus({
      phases,
      statusId: onHold ? phaseId : statusId,
    }),
    onHold,
  };
};

/** The phase of a project that has no status update: the first of its list. */
export const getFirstProjectPhaseId = (
  phases: ProjectPhaseStatus[],
): string => {
  const [first] = phases;

  if (!first) {
    throw new CommonError('A project phase list is empty');
  }

  return first.id;
};

/**
 * Whether a stored element is a phase of a list stored before kinds were
 * derived that is now a reserved status: one of kind `dropped`, or one with a
 * reserved id.
 */
const isOldDroppedPhase = (phase: Record<string, unknown>): boolean =>
  phase.kind === DROPPED_PROJECT_STATUS ||
  (typeof phase.id === 'string' &&
    RESERVED_PROJECT_STATUSES.includes(phase.id));

const reservedProjectStatus = (
  id: typeof ARCHIVED_PROJECT_STATUS | typeof DROPPED_PROJECT_STATUS,
): ProjectStatus => ({ id, label: null, kind: id, color: null });
