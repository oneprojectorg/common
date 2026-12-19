import type { ProjectStatus } from '@op/common/client';
import type { StatusDotIntent } from '@op/sense/StatusDot';

/** The label key in the `projects` namespace of each stored status. */
export const PROJECT_STATUS_LABEL_KEYS = {
  not_started: 'notStartedStatus',
  in_progress: 'inProgressStatus',
  complete: 'completeStatus',
  dropped: 'droppedStatus',
  archived: 'archivedStatus',
} as const satisfies Record<ProjectStatus, string>;

// Sense StatusDot has no hollow dot (not started, archived) and no primary
// intent (in progress), so these stand in until it does.
export const PROJECT_STATUS_INTENTS: Record<ProjectStatus, StatusDotIntent> = {
  not_started: 'neutral',
  in_progress: 'warning',
  complete: 'success',
  dropped: 'neutral',
  archived: 'neutral',
};

/** The phases on the track, in order. A dropped project stops on one of them. */
export const PROJECT_PHASES = [
  'not_started',
  'in_progress',
  'complete',
] as const satisfies ReadonlyArray<ProjectStatus>;
