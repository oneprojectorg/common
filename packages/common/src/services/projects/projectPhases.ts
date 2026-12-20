import { logger } from '@op/logging';

import { CommonError } from '../../utils';
import { isRecord } from '../../utils/isRecord';
import {
  ARCHIVED_PROJECT_STATUS,
  ON_HOLD_PROJECT_STATUS,
  PROJECT_PHASE_KINDS,
  type ProjectPhase,
  type ProjectPhaseStatus,
  type ProjectStatus,
  projectPhasesSchema,
} from './schemas';

/**
 * The phase list a process stores in `config.projectPhases`. Null when it
 * stores none; a list that does not parse is logged and read as none.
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

  const parsed = projectPhasesSchema.safeParse(stored);

  if (!parsed.success) {
    logger.error('Stored project phases do not parse', {
      error: parsed.error,
    });
    return null;
  }

  return parsed.data;
};

/** The stored list, or the default list, whose labels the client translates. */
export const resolveProjectPhases = (
  stored: ProjectPhase[] | null,
): ProjectPhaseStatus[] =>
  stored ??
  PROJECT_PHASE_KINDS.map((kind) => ({ id: kind, label: null, kind }));

/**
 * A stored status id with its label and kind. A default id that the list
 * left out keeps its own kind; any other id outside the list is a bug.
 */
export const resolveProjectStatus = ({
  phases,
  statusId,
}: {
  phases: ProjectPhaseStatus[];
  statusId: string;
}): ProjectStatus => {
  if (statusId === ARCHIVED_PROJECT_STATUS) {
    return { id: statusId, label: null, kind: ARCHIVED_PROJECT_STATUS };
  }

  const phase = phases.find(({ id }) => id === statusId);

  if (phase) {
    return phase;
  }

  const defaultKind = PROJECT_PHASE_KINDS.find((kind) => kind === statusId);

  if (defaultKind) {
    return { id: statusId, label: null, kind: defaultKind };
  }

  throw new CommonError(`Unknown project status: ${statusId}`);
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
