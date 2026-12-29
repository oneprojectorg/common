import { useTranslations } from '@/lib/i18n';

import { useProjectDates } from '../projectDates';

/** When the project's newest update was posted, or that it has none. */
export const ProjectLastUpdated = ({
  lastUpdatedAt,
}: {
  lastUpdatedAt: string | null;
}) => {
  const t = useTranslations('projects.list');
  const { formatDate } = useProjectDates();

  return (
    <p>
      {lastUpdatedAt
        ? t('lastUpdated', { date: formatDate(lastUpdatedAt) })
        : t('noUpdatesYet')}
    </p>
  );
};
