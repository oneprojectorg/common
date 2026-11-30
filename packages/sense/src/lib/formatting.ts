// Pinned so server and client render the same day. Matches the app's
// `APP_TIME_ZONE`.
const DISPLAY_TIME_ZONE = 'UTC';

export function formatDate(dateString: string, locale: string = 'en-US') {
  return new Date(dateString).toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    timeZone: DISPLAY_TIME_ZONE,
  });
}

export function formatDateRange(
  startDate?: string,
  endDate?: string,
  locale?: string,
) {
  if (startDate && endDate) {
    return `${formatDate(startDate, locale)} - ${formatDate(endDate, locale)}`;
  }
  if (startDate) {
    return formatDate(startDate, locale);
  }
  if (endDate) {
    return formatDate(endDate, locale);
  }
  return '';
}
