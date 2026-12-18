import { StatusDot, type StatusDotIntent } from '@op/sense/StatusDot';

import { useTranslations } from '@/lib/i18n';

export const PROJECT_STATUSES = [
  'notStarted',
  'inProgress',
  'complete',
  'dropped',
] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_LABEL_KEYS = {
  notStarted: 'notStartedStatus',
  inProgress: 'inProgressStatus',
  complete: 'completeStatus',
  dropped: 'droppedStatus',
} as const satisfies Record<ProjectStatus, string>;

// `StatusDot` has no hollow dot for "not started" and no primary dot for
// "in progress", so both use the nearest intent it has.
const INTENT_BY_STATUS: Record<ProjectStatus, StatusDotIntent> = {
  notStarted: 'neutral',
  inProgress: 'warning',
  complete: 'success',
  dropped: 'neutral',
};

/** The phase a project is in. Static until projects have a status. */
export const ProjectStatus = ({ status }: { status: ProjectStatus }) => {
  const t = useTranslations('projects.list');

  return (
    <StatusDot intent={INTENT_BY_STATUS[status]}>
      <span className="text-base text-foreground">
        {t(PROJECT_STATUS_LABEL_KEYS[status])}
      </span>
    </StatusDot>
  );
};
