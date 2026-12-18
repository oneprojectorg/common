import { formatDate } from '@/utils/formatting';
import { useLocale } from 'next-intl';

import { useTranslations } from '@/lib/i18n';

/**
 * When a steward last posted an update. The list card does not render it yet:
 * `projects.list` gives no date of the last update.
 */
export const ProjectLastUpdated = ({
  lastUpdatedAt,
}: {
  lastUpdatedAt?: string;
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
