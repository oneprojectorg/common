'use client';

import * as React from 'react';
import type { DayPickerProps, Locale } from 'react-day-picker';

interface CalendarLocale {
  /** date-fns locale from `@op/sense/CalendarLocales`. Somali has none; leave it unset for English. */
  locale?: Locale;
  /** Digit set, e.g. `arab` for Arabic-Indic digits. Latin when unset. */
  numerals?: DayPickerProps['numerals'];
}

const CalendarLocaleContext = React.createContext<CalendarLocale>({});

/**
 * Sets the locale and digits for every `Calendar` and date picker below it,
 * the way `DirectionProvider` sets their direction. Mount it once near the
 * root, beside `DirectionProvider`. A `locale` or `numerals` prop on a single
 * picker still wins.
 */
function CalendarLocaleProvider({
  locale,
  numerals,
  children,
}: CalendarLocale & { children: React.ReactNode }) {
  const value = React.useMemo(() => ({ locale, numerals }), [locale, numerals]);

  return (
    <CalendarLocaleContext.Provider value={value}>
      {children}
    </CalendarLocaleContext.Provider>
  );
}

/** The provider's locale and digits, with any explicit prop taking precedence. */
function useCalendarLocale(overrides: CalendarLocale = {}): CalendarLocale {
  const context = React.useContext(CalendarLocaleContext);

  return {
    locale: overrides.locale ?? context.locale,
    numerals: overrides.numerals ?? context.numerals,
  };
}

export { CalendarLocaleProvider, useCalendarLocale };
export type { CalendarLocale };
