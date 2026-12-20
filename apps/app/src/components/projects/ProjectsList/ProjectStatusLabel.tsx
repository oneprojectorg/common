import type { ProjectStatus } from '@op/common/client';
import { StatusDot } from '@op/sense/StatusDot';

import { ProjectStatusText } from '../ProjectStatusText';
import { getProjectStatusIntent } from '../projectStatus';

/** The phase a project is in, and whether it is on hold. */
export const ProjectStatusLabel = ({
  status,
  onHold,
}: {
  status: ProjectStatus;
  onHold: boolean;
}) => (
  <StatusDot intent={getProjectStatusIntent({ status, onHold })}>
    <span className="text-base text-foreground">
      <ProjectStatusText status={status} onHold={onHold} />
    </span>
  </StatusDot>
);
