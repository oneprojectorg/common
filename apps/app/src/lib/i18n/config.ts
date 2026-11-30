import { SUPPORTED_LOCALES } from '@op/common/locales';
import type { SupportedLocale } from '@op/common/locales';

export const i18nConfig = {
  defaultLocale: 'en' satisfies SupportedLocale,
  locales: [...SUPPORTED_LOCALES],
  localeDetection: true,
} as const;

export type Locale = SupportedLocale;

/**
 * Shared by server and client so formatted dates match during hydration
 * (React #418). The server cannot know the viewer's zone.
 */
export const APP_TIME_ZONE = 'UTC';

const RTL_LOCALES = new Set<SupportedLocale>(['ar']);

export const getLocaleDirection = (locale: string): 'ltr' | 'rtl' =>
  RTL_LOCALES.has(locale as SupportedLocale) ? 'rtl' : 'ltr';
