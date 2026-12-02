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
 * Gives every sense calendar and date picker below it the page's date-fns
 * locale; sense pickers throw without it. Mount it around a screen that has
 * pickers, not app-wide: the locale data and date-fns would otherwise load on
 * every page. English and Somali, which has no date-fns locale, leave it
 * unset. Client-side because a date-fns locale holds functions and can't
 * cross from a server page.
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
