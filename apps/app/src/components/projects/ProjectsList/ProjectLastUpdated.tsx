import { formatDate } from '@/utils/formatting';
import { useLocale } from 'next-intl';

import { useTranslations } from '@/lib/i18n';

/** When a steward last posted an update. Static until projects have updates. */
export const ProjectLastUpdated = ({
  lastUpdatedAt,
}: {
  lastUpdatedAt?: string | null;
}) => {
  const t = useTranslations('projects.list');
  const locale = useLocale();

  return (
    <p>
      {lastUpdatedAt
        ? t('lastUpdated', { date: formatDate(lastUpdatedAt, locale) })
        : t('noUpdatesYet')}
    </p>
  );
};
