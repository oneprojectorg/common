import {
  type ProjectStatus,
  type ProjectStatusKind,
  isProjectStatusKind,
} from '@op/common/client';
import type { StatusDotProps } from '@op/sense/StatusDot';

import { useTranslations } from '@/lib/i18n';

/** The label key in the `projects` namespace of each status kind. */
export const PROJECT_STATUS_LABEL_KEYS = {
  not_started: 'notStartedStatus',
  in_progress: 'inProgressStatus',
  complete: 'completeStatus',
  dropped: 'droppedStatus',
  archived: 'archivedStatus',
} as const satisfies Record<ProjectStatusKind, string>;

/** The look of a status dot. */
export type ProjectStatusDot = Pick<
  StatusDotProps,
  'intent' | 'swatch' | 'appearance'
>;

const PROJECT_STATUS_DOTS: Record<ProjectStatusKind, ProjectStatusDot> = {
  not_started: { intent: 'subtle', appearance: 'hollow' },
  in_progress: { intent: 'primary' },
  complete: { intent: 'success' },
  dropped: { intent: 'neutral' },
  archived: { intent: 'neutral', appearance: 'hollow' },
};

/**
 * The dot of a status: warning while the project is on hold, else the color
 * its process gave the phase, else the dot of its kind.
 */
export const getProjectStatusDot = ({
  status,
  onHold = false,
}: {
  status: Pick<ProjectStatus, 'kind' | 'color'>;
  /** Whether the project is on hold in the phase. Omit for a phase. */
  onHold?: boolean;
}): ProjectStatusDot => {
  if (onHold) {
    return { intent: 'warning' };
  }

  return status.color
    ? { swatch: status.color }
    : PROJECT_STATUS_DOTS[status.kind];
};

/**
 * The label of a status: the label its process gave it, or, for a phase of
 * the default list, dropped and archived, the translated label of its id.
 */
export const useProjectStatusLabel = () => {
  const t = useTranslations('projects');

  return ({ id, label }: Pick<ProjectStatus, 'id' | 'label'>): string => {
    if (label !== null) {
      return label;
    }

    return isProjectStatusKind(id) ? t(PROJECT_STATUS_LABEL_KEYS[id]) : id;
  };
};
