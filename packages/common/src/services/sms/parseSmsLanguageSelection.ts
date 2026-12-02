import type { SupportedLocale } from '../translation/locales';
import { SMS_LANGUAGE_MENU } from './smsLanguageMenu';

// A single digit with the same trailing punctuation the keywords accept.
// Multi-digit strings stay free for the signup-code (4-10 digits) and
// proposal-code (3-10 digits) grammars.
const SELECTION_PATTERN = /^([1-9])[.!]?$/;

// The menu invites Arabic and Bengali speakers, whose keyboards produce
// Arabic-Indic (U+0660-0669) and Bengali (U+09E6-09EF) digits.
const toAsciiDigits = (body: string): string =>
  body
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));

export const parseSmsLanguageSelection = (
  body: string,
): SupportedLocale | null => {
  const match = SELECTION_PATTERN.exec(toAsciiDigits(body.trim()));
  if (!match) {
    return null;
  }

  const digit = Number(match[1]);
  return (
    SMS_LANGUAGE_MENU.find((option) => option.digit === digit)?.locale ?? null
  );
};
