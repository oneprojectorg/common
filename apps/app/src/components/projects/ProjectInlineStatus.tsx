import type { ProjectStatus } from '@op/common/client';
import { StatusDot } from '@op/sense/StatusDot';
import { cn } from '@op/sense/lib/utils';

import { PROJECT_STATUS_INTENTS, useProjectStatusLabel } from './projectStatus';

/** A status with its dot, inside a sentence such as "moved this to …". */
export const ProjectInlineStatus = ({
  status,
  className,
}: {
  status: ProjectStatus;
  className?: string;
}) => {
  const getStatusLabel = useProjectStatusLabel();

  return (
    <StatusDot
      intent={PROJECT_STATUS_INTENTS[status.kind]}
      className={cn('inline-flex align-baseline', className)}
    >
      <bdi>{getStatusLabel(status)}</bdi>
    </StatusDot>
  );
};
