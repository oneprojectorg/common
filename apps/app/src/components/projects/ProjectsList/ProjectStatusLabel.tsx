import { StatusDot } from '@op/sense/StatusDot';

import { useTranslations } from '@/lib/i18n';

import {
  PROJECT_STATUS_INTENTS,
  PROJECT_STATUS_LABEL_KEYS,
  type ProjectStatus,
} from '../projectStatus';

/** The phase a project is in. Static until projects have a status. */
export const ProjectStatusLabel = ({ status }: { status: ProjectStatus }) => {
  const t = useTranslations('projects');

  return (
    <StatusDot intent={PROJECT_STATUS_INTENTS[status]}>
      <span className="text-base text-foreground">
        {t(PROJECT_STATUS_LABEL_KEYS[status])}
      </span>
    </StatusDot>
  );
};
