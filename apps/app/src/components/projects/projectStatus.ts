import type { StatusDotIntent } from '@op/sense/StatusDot';

export const PROJECT_STATUSES = [
  'notStarted',
  'inProgress',
  'complete',
  'dropped',
] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** Keys in the `projects` namespace. */
export const PROJECT_STATUS_LABEL_KEYS = {
  notStarted: 'notStartedStatus',
  inProgress: 'inProgressStatus',
  complete: 'completeStatus',
  dropped: 'droppedStatus',
} as const satisfies Record<ProjectStatus, string>;

// Sense StatusDot has no hollow dot (not started) and no primary intent (in
// progress), so these stand in until it does.
export const PROJECT_STATUS_INTENTS: Record<ProjectStatus, StatusDotIntent> = {
  notStarted: 'neutral',
  inProgress: 'warning',
  complete: 'success',
  dropped: 'neutral',
};
