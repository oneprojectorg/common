import type { Cadence } from '@op/types/cadence';

/**
 * The next date of the cadence after `after`, as `YYYY-MM-DD`: `months`
 * months after it, or the first listed date after it. Null when no listed
 * date is after it. A month without the day of `after` gives its last day.
 */
export const getNextCadenceDate = ({
  cadence,
  after,
}: {
  cadence: Cadence;
  /** A `YYYY-MM-DD` day. */
  after: string;
}): string | null => {
  if (cadence.kind === 'dates') {
    return [...cadence.dates].sort().find((date) => date > after) ?? null;
  }

  const [year = 0, month = 1, day = 1] = after.split('-').map(Number);
  const monthIndex = month - 1 + cadence.months;
  const nextYear = year + Math.floor(monthIndex / 12);
  const nextMonth = (monthIndex % 12) + 1;
  // Day 0 of the next month is the last day of this one.
  const lastDay = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();

  return [
    String(nextYear).padStart(4, '0'),
    String(nextMonth).padStart(2, '0'),
    String(Math.min(day, lastDay)).padStart(2, '0'),
  ].join('-');
};
