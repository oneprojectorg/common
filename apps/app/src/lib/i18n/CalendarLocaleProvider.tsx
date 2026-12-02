'use client';

import { isSupportedLocale } from '@op/common/locales';
import type { SupportedLocale } from '@op/common/locales';
import { CalendarLocaleProvider } from '@op/sense/CalendarLocaleProvider';
import { ar, bn, enUS, es, fr, hu, ptBR } from '@op/sense/CalendarLocales';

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
 * Gives every sense calendar and date picker the page's date-fns locale.
 * English and Somali, which has no date-fns locale, leave it unset and the
 * pickers fall back to English. Client-side because a date-fns locale holds
 * functions and can't cross from the server layout.
 */
export function AppCalendarLocaleProvider({
  locale,
  children,
}: {
  locale: string;
  children: React.ReactNode;
}) {
  return (
    <CalendarLocaleProvider
      locale={isSupportedLocale(locale) ? CALENDAR_LOCALES[locale] : undefined}
    >
      {children}
    </CalendarLocaleProvider>
  );
}
