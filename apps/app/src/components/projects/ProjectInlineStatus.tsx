import type { ProjectStatus } from '@op/common/client';
import { StatusDot } from '@op/sense/StatusDot';
import { cn } from '@op/sense/lib/utils';

import { useTranslations } from '@/lib/i18n';

import {
  PROJECT_STATUS_INTENTS,
  PROJECT_STATUS_LABEL_KEYS,
} from './projectStatus';

/** A status with its dot, inside a sentence such as "moved this to …". */
export const ProjectInlineStatus = ({
  status,
  className,
}: {
  status: ProjectStatus;
  className?: string;
}) => {
  const t = useTranslations('projects');

  return (
    <StatusDot
      intent={PROJECT_STATUS_INTENTS[status]}
      className={cn('inline-flex align-baseline', className)}
    >
      {t(PROJECT_STATUS_LABEL_KEYS[status])}
    </StatusDot>
  );
};
