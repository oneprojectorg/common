import type { ProjectStatus } from '@op/common/client';
import { StatusDot } from '@op/sense/StatusDot';

import {
  PROJECT_STATUS_INTENTS,
  useProjectStatusLabel,
} from '../projectStatus';

/** The phase a project is in. */
export const ProjectStatusLabel = ({ status }: { status: ProjectStatus }) => {
  const getStatusLabel = useProjectStatusLabel();

  return (
    <StatusDot intent={PROJECT_STATUS_INTENTS[status.kind]}>
      <bdi className="text-base text-foreground">{getStatusLabel(status)}</bdi>
    </StatusDot>
  );
};
