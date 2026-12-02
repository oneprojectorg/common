'use client';

import { isSupportedLocale } from '@op/common/locales';
import type { SupportedLocale } from '@op/common/locales';
import { ar, bn, enUS, es, fr, hu, ptBR } from '@op/sense/CalendarLocales';
import { useLocale } from 'next-intl';

import { getLocaleDirection } from './config';

type CalendarLocale = typeof enUS;

const CALENDAR_LOCALES: Record<SupportedLocale, CalendarLocale | undefined> = {
  en: undefined,
  es,
  fr,
  pt: ptBR,
  bn,
  // Somali has no date-fns locale, so it falls back to English.
  so: undefined,
  ar,
  hu,
};

/**
 * The date-fns locale and text direction for the sense date pickers. English
 * and Somali return no locale, which the pickers read as English.
 */
export function getCalendarLocale(locale: string) {
  return {
    locale: isSupportedLocale(locale) ? CALENDAR_LOCALES[locale] : undefined,
    dir: getLocaleDirection(locale),
  };
}

export function useCalendarLocale() {
  return getCalendarLocale(useLocale());
}
