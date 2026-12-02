'use client';

import { isSupportedLocale } from '@op/common/locales';
import type { SupportedLocale } from '@op/common/locales';
import { CalendarLocaleProvider } from '@op/sense/CalendarLocaleProvider';
import { ar, bn, es, fr, hu, ptBR } from '@op/sense/CalendarLocales';
import type { ComponentProps, ReactNode } from 'react';

type CalendarLocale = ComponentProps<typeof CalendarLocaleProvider>['locale'];

// English and Somali (no date-fns locale) leave it unset.
const CALENDAR_LOCALES: Record<SupportedLocale, CalendarLocale> = {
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
 * Gives the sense pickers below it the page's date-fns locale. Mount it per
 * screen with pickers, not app-wide, to keep date-fns off every other page.
 */
export function AppCalendarLocaleProvider({
  locale,
  children,
}: {
  locale: string;
  children: ReactNode;
}) {
  return (
    <CalendarLocaleProvider
      locale={isSupportedLocale(locale) ? CALENDAR_LOCALES[locale] : undefined}
    >
      {children}
    </CalendarLocaleProvider>
  );
}
