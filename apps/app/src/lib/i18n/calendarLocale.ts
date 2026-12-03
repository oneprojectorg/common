'use client';

import { isSupportedLocale } from '@op/common/locales';
import type { SupportedLocale } from '@op/common/locales';
import { ar, bn, enUS, es, fr, hu, ptBR } from '@op/sense/CalendarLocales';
import { useLocale } from 'next-intl';

const CALENDAR_LOCALES: Record<SupportedLocale, typeof enUS | undefined> = {
  en: undefined,
  es,
  fr,
  pt: ptBR,
  bn,
  so: undefined,
  ar,
  hu,
};

/**
 * The date-fns locale for the sense date pickers. English and Somali, which
 * has no date-fns locale, return undefined and the pickers fall back to English.
 * Direction comes from the `DirectionProvider` in the locale layout.
 */
export function useCalendarLocale() {
  const locale = useLocale();
  return isSupportedLocale(locale) ? CALENDAR_LOCALES[locale] : undefined;
}
