import type { ProjectStatus } from '@op/common/client';

import { useTranslations } from '@/lib/i18n';

import { useProjectStatusLabel } from './projectStatus';

/** A project's phase label, and " · On hold" when it is on hold. */
export const ProjectStatusText = ({
  status,
  onHold,
}: {
  status: ProjectStatus;
  onHold: boolean;
}) => {
  const t = useTranslations('projects');
  const getStatusLabel = useProjectStatusLabel();

  return (
    <>
      <bdi>{getStatusLabel(status)}</bdi>
      {onHold ? ` · ${t('onHoldStatus')}` : null}
    </>
  );
};
