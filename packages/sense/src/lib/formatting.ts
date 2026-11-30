// Pinned so server and client render the same day. Matches the app's
// `APP_TIME_ZONE`.
export const DISPLAY_TIME_ZONE = 'UTC';

// Date-only strings ("2026-06-01") are calendar dates, not instants.
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function formatDate(
  dateString: string,
  locale: string = 'en-US',
  timeZone: string = DISPLAY_TIME_ZONE,
) {
  return new Date(dateString).toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    timeZone: DATE_ONLY.test(dateString) ? 'UTC' : timeZone,
  });
}

export function formatDateRange(
  startDate?: string,
  endDate?: string,
  locale?: string,
  timeZone?: string,
) {
  if (startDate && endDate) {
    return `${formatDate(startDate, locale, timeZone)} - ${formatDate(endDate, locale, timeZone)}`;
  }
  if (startDate) {
    return formatDate(startDate, locale, timeZone);
  }
  if (endDate) {
    return formatDate(endDate, locale, timeZone);
  }
  return '';
}
