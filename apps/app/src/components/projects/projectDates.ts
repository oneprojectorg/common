import { useFormatter, useNow } from 'next-intl';

import { useTranslations } from '@/lib/i18n';

type ProjectDateFormat = Pick<ReturnType<typeof useFormatter>, 'dateTime'>;

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Project dates for display: `formatDate` gives "Mar 4", with the year only
 * when it is not the current year; `formatRelativeDate` also gives "Today" or
 * "Yesterday"; `formatDay` formats a `YYYY-MM-DD` day, such as a due date.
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
    formatDay: (day: string) => formatProjectDay({ day, now, format }),
  };
};

/**
 * A `YYYY-MM-DD` day as "Mar 4", with the year only when it is not the
 * current year. A day has no time, so it is read and shown in UTC.
 */
export const formatProjectDay = ({
  day,
  now,
  format,
}: {
  day: string;
  now: Date;
  format: ProjectDateFormat;
}): string => {
  const value = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(value.getTime())) {
    return day;
  }

  const isCurrentYear = value.getUTCFullYear() === now.getUTCFullYear();

  return format.dateTime(value, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
    ...(isCurrentYear ? {} : { year: 'numeric' }),
  });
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

  if (isSameProjectDay({ date: value, day: now, format })) {
    return labels.today;
  }
  if (
    isSameProjectDay({
      date: value,
      day: new Date(now.getTime() - MILLISECONDS_PER_DAY),
      format,
    })
  ) {
    return labels.yesterday;
  }

  return formatProjectDate({ date, now, format });
};

/** Whether `date` falls on the calendar day of `day`, in the formatter's time zone, not in UTC. */
export const isSameProjectDay = ({
  date,
  day,
  format,
}: {
  date: Date;
  day: Date;
  format: ProjectDateFormat;
}): boolean => {
  const toDay = (value: Date) =>
    format.dateTime(value, {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    });

  return toDay(date) === toDay(day);
};
