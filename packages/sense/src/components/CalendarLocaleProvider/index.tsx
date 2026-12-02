'use client';

import * as React from 'react';
import type { DayPickerProps, Locale } from 'react-day-picker';

interface CalendarLocale {
  /** date-fns locale from `@op/sense/CalendarLocales`. Leave it unset for English, and for Somali, which has none. */
  locale?: Locale;
  /** Digit set, e.g. `arab` for Arabic-Indic digits. Latin when unset. */
  numerals?: DayPickerProps['numerals'];
}

const CalendarLocaleContext = React.createContext<CalendarLocale | null>(null);

/**
 * Sets the locale and digits for every `Calendar` and date picker below it; a
 * prop on one picker still wins. A picker with neither this nor a `locale`
 * prop throws in development and falls back to English in production.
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

function useCalendarLocaleContext(hasLocaleProp: boolean): CalendarLocale {
  const context = React.useContext(CalendarLocaleContext);
  if (!context && !hasLocaleProp && process.env.NODE_ENV !== 'production') {
    throw new Error(
      'A sense calendar or date picker needs a CalendarLocaleProvider above it or a locale prop.',
    );
  }

  return context ?? {};
}

function useCalendarLocale(overrides: CalendarLocale): CalendarLocale {
  const context = useCalendarLocaleContext(overrides.locale !== undefined);

  return {
    locale: overrides.locale ?? context.locale,
    numerals: overrides.numerals ?? context.numerals,
  };
}

export { CalendarLocaleProvider, useCalendarLocale, useCalendarLocaleContext };
