// Relative on purpose: importing it as '@op/core/locales.mjs' makes the
// package depend on itself, which Next's og-image bundling turns into a
// circular chunk (TDZ crash while collecting page data).
import { SUPPORTED_LOCALES } from '../locales.mjs';

export { SUPPORTED_LOCALES };

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

/** Narrows an app locale (e.g. next-intl's `useLocale()`) to a platform-supported one. */
export const isSupportedLocale = (locale: string): locale is SupportedLocale =>
  SUPPORTED_LOCALES.some((supported) => supported === locale);
