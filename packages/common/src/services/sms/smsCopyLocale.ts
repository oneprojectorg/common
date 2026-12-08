import type { SupportedLocale } from '../translation/locales';

// Every supported locale has its own SMS copy; a missing locale falls back to
// English. Only the Spanish copy stays GSM-7-safe: no accents on a i o u
// (Asana 1221292066351624).
export type SmsCopyLocale = SupportedLocale;

export const toSmsCopyLocale = (
  locale: SupportedLocale | undefined,
): SmsCopyLocale => locale ?? 'en';
