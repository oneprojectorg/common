import type { SupportedLocale } from '../translation/locales';

// The locales the SMS copy is written in. The other supported locales fall
// back to English until their copy exists (Asana 1219514574288107). Spanish
// copy is GSM-7-safe: no accents on a i o u (Asana 1221292066351624).
export type SmsCopyLocale = 'en' | 'es';

export const toSmsCopyLocale = (
  locale: SupportedLocale | undefined,
): SmsCopyLocale => (locale === 'es' ? 'es' : 'en');
