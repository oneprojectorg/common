/**
 * Shared formatting utilities for consistent display across the application
 */
import { APP_TIME_ZONE } from '@/lib/i18n/config';

// Date-only strings ("2026-06-01") are calendar dates, not instants.
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function formatNumber(value: number, locale: string = 'en-US'): string {
  return new Intl.NumberFormat(locale).format(value);
}

/**
 * Format currency amount using locale-aware formatting
 */
export function formatCurrency(
  amount: number,
  locale: string = 'en-US',
  currency: string = 'USD',
): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
  }).format(amount);
}

/**
 * Format an awarded amount for a results card: whole millions read as "M"
 * ($2,000,000 → $2M), whole thousands as "K" ($20,000 → $20K); anything else
 * keeps the full amount.
 */
export function formatAwardedAmount({
  amount,
  currency,
}: {
  amount: number;
  currency: string;
}): string {
  if (amount >= 1_000_000 && amount % 1_000_000 === 0) {
    return `${formatCurrency(amount / 1_000_000, undefined, currency)}M`;
  }
  if (amount >= 1000 && amount % 1000 === 0) {
    return `${formatCurrency(amount / 1000, undefined, currency)}K`;
  }
  return formatCurrency(amount, undefined, currency);
}

/**
 * Format single date using locale-aware formatting
 */
export function formatDate(
  dateString: string | null | undefined,
  locale: string = 'en-US',
  options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  },
): string {
  if (!dateString) {
    return formatDate(new Date().toISOString(), locale, options);
  }

  return new Date(dateString).toLocaleDateString(locale, {
    timeZone: APP_TIME_ZONE,
    ...options,
    ...(DATE_ONLY.test(dateString) && { timeZone: 'UTC' }),
  });
}

/**
 * Includes the time and zone: phases end at an exact instant, not at the end
 * of a day.
 */
export const DEADLINE_FORMAT = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
} as const;

export function formatDeadline(
  dateString: string,
  locale: string = 'en-US',
  timeZone: string = APP_TIME_ZONE,
): string {
  return new Date(dateString).toLocaleString(locale, {
    ...DEADLINE_FORMAT,
    timeZone,
  });
}

/**
 * A date range with its year: once when both ends share it, else on each end.
 */
export function formatDateRange(
  startDate?: string,
  endDate?: string,
  locale: string = 'en-US',
): string {
  const options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  };
  const start = startDate ? new Date(startDate) : null;
  const end = endDate ? new Date(endDate) : null;
  if (startDate && start && end && isValidDate(start) && isValidDate(end)) {
    return new Intl.DateTimeFormat(locale, {
      ...options,
      timeZone: DATE_ONLY.test(startDate) ? 'UTC' : APP_TIME_ZONE,
    }).formatRange(start, end);
  }
  if (startDate) {
    return formatDate(startDate, locale, options);
  }
  if (endDate) {
    return formatDate(endDate, locale, options);
  }
  return '';
}

const isValidDate = (date: Date) => !Number.isNaN(date.getTime());

/**
 * Calculate days remaining from end date
 */
export function calculateDaysRemaining(endDate?: string): number | null {
  if (!endDate) return null;

  const end = new Date(endDate);
  const today = new Date();
  const diffTime = end.getTime() - today.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

/**
 * Format a byte count as a human-readable file size (e.g. `4.8 MB`).
 *
 * Lives here rather than in a design-system package so app surfaces don't have
 * to pull in the design system just for a number formatter.
 */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) {
    return '0 Bytes';
  }
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.min(
    Math.floor(Math.log(bytes) / Math.log(k)),
    sizes.length - 1,
  );
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

/**
 * Date-time format options for next-intl's `useFormatter().dateTime()`.
 * Pair with `useDisplayTimeZone()` for the zone.
 */
export const DATE_TIME_FORMAT = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
} as const;
