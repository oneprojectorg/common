import { isValid, parse } from 'date-fns';
import type { Locale } from 'react-day-picker';

/**
 * A date formatter for the pickers' trigger text. Digits default to Latin so
 * the text matches the calendar grid, which uses Latin digits unless it gets
 * `numerals` too.
 */
export function getPickerDateFormatter(
  locale: Locale | undefined,
  numerals: string | undefined,
  dateStyle: 'medium' | 'long',
) {
  return new Intl.DateTimeFormat(locale?.code ?? 'en-US', {
    dateStyle,
    numberingSystem: numerals ?? 'latn',
  });
}

/**
 * Parses typed text in the locale's short date format (`P`: 07/04/2026 in
 * English, 04/07/2026 in French, 2026. 07. 04. in Hungarian) or as ISO
 * `yyyy-MM-dd`. Arabic-Indic and Bengali digits are read as Latin ones.
 * Returns undefined for anything else, a year under four digits, or an
 * impossible day such as 02/31.
 */
export function parseTypedDate(
  input: string,
  locale: Locale | undefined,
): Date | undefined {
  const text = toLatinDigits(input.trim());
  const referenceDate = new Date();

  for (const pattern of ['P', 'yyyy-MM-dd']) {
    const date = parse(text, pattern, referenceDate, { locale });
    if (isValid(date) && date.getFullYear() >= 1000) {
      return date;
    }
  }

  return undefined;
}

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

const DIGIT_BLOCKS = [0x0660, 0x06f0, 0x09e6];

function toLatinDigits(text: string) {
  return text.replace(/[٠-٩۰-۹০-৯]/g, (digit) => {
    const code = digit.charCodeAt(0);
    const zero = DIGIT_BLOCKS.find(
      (start) => code >= start && code <= start + 9,
    );
    return String(code - (zero ?? code));
  });
}
