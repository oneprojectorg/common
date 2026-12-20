import {
  type ProjectStatus,
  type ProjectStatusKind,
  isProjectStatusKind,
} from '@op/common/client';
import type { StatusDotIntent } from '@op/sense/StatusDot';

import { useTranslations } from '@/lib/i18n';

/** The label key in the `projects` namespace of each status kind. */
export const PROJECT_STATUS_LABEL_KEYS = {
  not_started: 'notStartedStatus',
  in_progress: 'inProgressStatus',
  complete: 'completeStatus',
  dropped: 'droppedStatus',
  archived: 'archivedStatus',
} as const satisfies Record<ProjectStatusKind, string>;

// Sense StatusDot has no hollow dot (not started, archived) and no primary
// intent (in progress), so these stand in until it does.
export const PROJECT_STATUS_INTENTS: Record<
  ProjectStatusKind,
  StatusDotIntent
> = {
  not_started: 'neutral',
  in_progress: 'warning',
  complete: 'success',
  dropped: 'neutral',
  archived: 'neutral',
};

/**
 * The dot of a project's status. On hold has the warning dot, which in
 * progress shares until sense has a primary intent; the "On hold" text tells
 * them apart.
 */
export const getProjectStatusIntent = ({
  status,
  onHold,
}: {
  status: Pick<ProjectStatus, 'kind'>;
  onHold: boolean;
}): StatusDotIntent =>
  onHold ? 'warning' : PROJECT_STATUS_INTENTS[status.kind];

/**
 * The label of a status: the label its process gave it, or, for a phase of
 * the default list and for archived, the translated label of its id.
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
