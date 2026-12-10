import { isValid, parse } from 'date-fns';
import { dateMatchModifiers } from 'react-day-picker';
import type { DayPickerProps, Locale } from 'react-day-picker';

import { toLatinDigits } from './digits';

export interface PickerLocaleProps {
  /**
   * date-fns locale from `@op/sense/CalendarLocales`. Sets the month and
   * weekday names, the first day of the week and the date format. Defaults to
   * the nearest `CalendarLocaleProvider`.
   */
  locale?: Locale;
  /** Text and keyboard direction. Defaults to the nearest `DirectionProvider`. */
  dir?: 'ltr' | 'rtl';
}

export interface PickerNumeralsProps {
  /** Digit set for the calendar and the shown date, e.g. `arab` for Arabic-Indic digits. Defaults to the nearest `CalendarLocaleProvider`, then Latin. */
  numerals?: DayPickerProps['numerals'];
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Digits default to Latin and the calendar to Gregorian, matching the grid. */
export function getPickerDateFormatter(
  locale: Locale | undefined,
  numerals: string | undefined,
  dateStyle: 'medium' | 'long',
) {
  const code = locale?.code ?? 'en-US';
  const numberingSystem = numerals ?? 'latn';
  const key = `${code}|${numberingSystem}|${dateStyle}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(code, {
      dateStyle,
      numberingSystem,
      calendar: 'gregory',
    });
    formatters.set(key, formatter);
  }
  return formatter;
}

/** The days strictly between two days, in either order, as a DayPicker matcher. */
export function getDaysBetween(a: Date, b: Date) {
  return a < b ? { after: a, before: b } : { after: b, before: a };
}

export function isValidDate(date: Date | undefined): date is Date {
  return date !== undefined && isValid(date);
}

/** Reads the locale's short date (`P`) or `yyyy-MM-dd`; undefined for anything else. */
export function parseTypedDate(
  input: string,
  locale: Locale | undefined,
): Date | undefined {
  const text = toLatinDigits(input.replace(BIDI_MARKS, '').trim());
  const referenceDate = new Date();

  for (const pattern of ['P', 'yyyy-MM-dd']) {
    const date = parse(text, pattern, referenceDate, { locale });
    if (isValid(date) && date.getFullYear() >= 1000) {
      return date;
    }
  }

  return undefined;
}

// Intl output in RTL locales carries these around separators, so pasted dates have them.
const BIDI_MARKS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

export function getDateBounds(
  minDate: Date | undefined,
  maxDate: Date | undefined,
) {
  if (minDate && maxDate) {
    return { before: minDate, after: maxDate };
  }
  if (minDate) {
    return { before: minDate };
  }
  if (maxDate) {
    return { after: maxDate };
  }
  return undefined;
}

/** Whether the calendar from `getDateBounds` lets this day be picked. */
export function isWithinDateBounds(
  day: Date,
  minDate: Date | undefined,
  maxDate: Date | undefined,
) {
  const bounds = getDateBounds(minDate, maxDate);
  return !bounds || !dateMatchModifiers(day, bounds);
}
