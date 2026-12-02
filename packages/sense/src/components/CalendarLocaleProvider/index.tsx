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
 * Sets the locale and digits for every `Calendar` and date picker below it,
 * the way `DirectionProvider` sets their direction. A `locale` or `numerals`
 * prop on a single picker still wins.
 *
 * Required: a picker with neither this provider nor a `locale` prop throws,
 * so a screen that forgets it fails in development instead of reading typed
 * dates in the wrong order. Mount it with no `locale` for English.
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
  if (!context && !hasLocaleProp) {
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
