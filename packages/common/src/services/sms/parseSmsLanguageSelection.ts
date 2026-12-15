import type { SupportedLocale } from '../translation/locales';
import { SMS_LANGUAGE_MENU } from './smsLanguageMenu';

const SELECTION_PATTERN = /^([1-9])[.!]?$/;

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
