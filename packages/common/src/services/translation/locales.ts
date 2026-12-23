import { SUPPORTED_LOCALES } from '@op/common/locales.mjs';

export { SUPPORTED_LOCALES };

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

/** Narrows an app locale (e.g. next-intl's `useLocale()`) to one we translate into. */
export const isSupportedLocale = (locale: string): locale is SupportedLocale =>
  SUPPORTED_LOCALES.some((supported) => supported === locale);

/** The locales written right to left. A printed ballot mirrors its layout for them. */
const RTL_LOCALES: ReadonlySet<SupportedLocale> = new Set<SupportedLocale>([
  'ar',
]);

/** The text direction of a locale; an unknown locale reads left to right. */
export const getLocaleDirection = (locale: string): 'ltr' | 'rtl' =>
  isSupportedLocale(locale) && RTL_LOCALES.has(locale) ? 'rtl' : 'ltr';

/**
 * Maps platform locale codes to DeepL target language codes.
 * DeepL requires regional variants for some languages (e.g. EN-US, PT-BR).
 */
export const LOCALE_TO_DEEPL: Record<SupportedLocale, string> = {
  en: 'EN-US',
  es: 'ES',
  fr: 'FR',
  pt: 'PT-BR',
  bn: 'BN',
  so: 'SO',
  ar: 'AR',
  hu: 'HU',
} as const;

/**
 * Locales that DeepL does not support and must be routed to OpenL (via
 * RapidAPI) instead. The value is OpenL's target language code.
 */
export const LOCALE_TO_OPENL = {
  so: 'so',
} as const satisfies Partial<Record<SupportedLocale, string>>;

/** True when a locale must be translated by OpenL rather than DeepL. */
export function usesOpenL(
  locale: SupportedLocale,
): locale is keyof typeof LOCALE_TO_OPENL {
  return locale in LOCALE_TO_OPENL;
}
