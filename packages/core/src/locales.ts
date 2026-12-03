import { SUPPORTED_LOCALES } from '@op/core/locales.mjs';

export { SUPPORTED_LOCALES };

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

/** Narrows an app locale (e.g. next-intl's `useLocale()`) to a platform-supported one. */
export const isSupportedLocale = (locale: string): locale is SupportedLocale =>
  SUPPORTED_LOCALES.some((supported) => supported === locale);
