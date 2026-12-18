import { useFormatter, useNow } from 'next-intl';

import { useTranslations } from '@/lib/i18n';

type UpdateDay = 'today' | 'yesterday' | 'thisYear' | 'otherYear';

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Returns a function that formats when an update, a reply or a timeline event
 * happened: "Today", "Yesterday", "Dec 3", or "Dec 3, 2025" in another year.
 * An unparseable date gives an empty string.
 */
export const useFormatUpdateDate = () => {
  const t = useTranslations('projects.updates');
  const format = useFormatter();
  const now = useNow();

  return (value: string | Date) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return '';
    }

    switch (getUpdateDay({ date, now })) {
      case 'today':
        return t('todayDate');
      case 'yesterday':
        return t('yesterdayDate');
      case 'thisYear':
        return format.dateTime(date, { month: 'short', day: 'numeric' });
      case 'otherYear':
        return format.dateTime(date, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
    }
  };
};

/**
 * Which calendar day `date` falls on, seen from `now`. Days are counted in UTC,
 * the time zone the app formats dates in.
 */
export const getUpdateDay = ({
  date,
  now,
}: {
  date: Date;
  now: Date;
}): UpdateDay => {
  const daysAgo = Math.round(
    (getUtcDayStart(now) - getUtcDayStart(date)) / MILLISECONDS_PER_DAY,
  );

  if (daysAgo <= 0) {
    return 'today';
  }
  if (daysAgo === 1) {
    return 'yesterday';
  }
  if (date.getUTCFullYear() === now.getUTCFullYear()) {
    return 'thisYear';
  }
  return 'otherYear';
};

const getUtcDayStart = (date: Date) =>
  Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
