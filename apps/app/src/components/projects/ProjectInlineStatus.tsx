import type { ProjectStatus } from '@op/common/client';
import { StatusDot } from '@op/sense/StatusDot';
import { cn } from '@op/sense/lib/utils';

import { getProjectStatusDot, useProjectStatusLabel } from './projectStatus';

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
      {...getProjectStatusDot({ status })}
      className={cn('inline-flex align-baseline', className)}
    >
      <bdi>{getStatusLabel(status)}</bdi>
    </StatusDot>
  );
};
