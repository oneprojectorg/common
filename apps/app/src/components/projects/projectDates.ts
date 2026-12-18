import { useFormatter, useNow } from 'next-intl';

import { useTranslations } from '@/lib/i18n';

type ProjectDateFormat = Pick<ReturnType<typeof useFormatter>, 'dateTime'>;

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Project dates for display: `formatDate` gives "Mar 4", with the year only
 * when it is not the current year; `formatRelativeDate` also gives "Today" or
 * "Yesterday".
 */
export const useProjectDates = () => {
  const format = useFormatter();
  const now = useNow();
  const t = useTranslations('projects');

  return {
    formatDate: (date: string) => formatProjectDate({ date, now, format }),
    formatRelativeDate: (date: string) =>
      formatProjectRelativeDate({
        date,
        now,
        format,
        labels: { today: t('today'), yesterday: t('yesterday') },
      }),
  };
};

export const formatProjectDate = ({
  date,
  now,
  format,
}: {
  date: string;
  now: Date;
  format: ProjectDateFormat;
}): string => {
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) {
    return date;
  }

  const isCurrentYear =
    format.dateTime(value, { year: 'numeric' }) ===
    format.dateTime(now, { year: 'numeric' });

  return format.dateTime(value, {
    month: 'short',
    day: 'numeric',
    ...(isCurrentYear ? {} : { year: 'numeric' }),
  });
};

export const formatProjectRelativeDate = ({
  date,
  now,
  format,
  labels,
}: {
  date: string;
  now: Date;
  format: ProjectDateFormat;
  /** The translated words for the two relative days. */
  labels: { today: string; yesterday: string };
}): string => {
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) {
    return date;
  }

  // Compared as calendar days in the formatter's time zone, not in UTC.
  const toDay = (day: Date) =>
    format.dateTime(day, { year: 'numeric', month: 'numeric', day: 'numeric' });
  const day = toDay(value);

  if (day === toDay(now)) {
    return labels.today;
  }
  if (day === toDay(new Date(now.getTime() - MILLISECONDS_PER_DAY))) {
    return labels.yesterday;
  }

  return formatProjectDate({ date, now, format });
};
