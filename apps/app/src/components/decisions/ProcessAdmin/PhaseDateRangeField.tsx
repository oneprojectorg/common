'use client';

import { DateRangePicker } from '@op/sense/DateRangePicker';
import type { DateRange } from '@op/sense/DateRangePicker';

import type { PhaseWindow } from './usePhaseDraft';

export function PhaseDateRangeField({
  labelId,
  placeholder,
  endPlaceholder,
  startPrompt,
  endPrompt,
  errorMessage,
  value,
  saved,
  earlierWindows,
  describedBy,
  disabled = false,
  onChange,
}: {
  labelId: string;
  placeholder: string;
  endPlaceholder: string;
  startPrompt: string;
  endPrompt: string;
  errorMessage?: string;
  value: PhaseWindow;
  saved: PhaseWindow;
  earlierWindows: PhaseWindow[];
  describedBy?: string;
  disabled?: boolean;
  onChange: (value: PhaseWindow) => void;
}) {
  const start = toCalendarDay(value.startDate);
  const end = toCalendarDay(value.endDate);
  const firstFree = getFirstFreeDay(earlierWindows);

  const commit = (range: DateRange | undefined) => {
    const from = range?.from;
    const to = range?.to;
    if (!from) {
      return;
    }
    // A start picked without an end stays in the draft, so the field can ask for the end.
    if (!to) {
      const start = toCalendarDay(value.startDate);
      if (!value.endDate && start && isSameDay(from, start)) {
        return;
      }
      onChange({ startDate: toStoredStart(from) });
      return;
    }
    // Picking the saved days again restores their stored times, so the window is no longer an edit.
    const isSaved = hasDays(saved, from, to);
    const isUnchanged = hasDays(value, from, to);
    onChange(
      isSaved
        ? saved
        : isUnchanged
          ? value
          : { startDate: toStoredStart(from), endDate: toStoredEnd(to) },
    );
  };

  return (
    <DateRangePicker
      value={{ from: start, to: end }}
      onChange={commit}
      minDate={firstFree}
      defaultMonth={firstFree}
      placeholder={placeholder}
      endPlaceholder={endPlaceholder}
      startPrompt={startPrompt}
      endPrompt={endPrompt}
      errorMessage={errorMessage}
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      disabled={disabled}
    />
  );
}

/** Stored days are UTC midnight; noon local keeps the calendar on the same day in every time zone. */
function toCalendarDay(stored: string | undefined): Date | undefined {
  if (!stored) {
    return undefined;
  }
  const date = new Date(stored);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }
  return new Date(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    12,
  );
}

/** A window starts at the first instant of its first day and ends at the last instant of its last day, both UTC. */
function toStoredStart(day: Date): string {
  return new Date(
    Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()),
  ).toISOString();
}

function toStoredEnd(day: Date): string {
  return new Date(
    Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59, 999),
  ).toISOString();
}

function hasDays(window: PhaseWindow, from: Date, to: Date): boolean {
  const start = toCalendarDay(window.startDate);
  const end = toCalendarDay(window.endDate);
  return !!start && !!end && isSameDay(from, start) && isSameDay(to, end);
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function getFirstFreeDay(windows: PhaseWindow[]): Date | undefined {
  const ends = windows.flatMap((window) => {
    const end = toCalendarDay(window.endDate ?? window.startDate);
    return end ? [end.getTime()] : [];
  });
  if (ends.length === 0) {
    return undefined;
  }
  const lastEnd = new Date(Math.max(...ends));
  return new Date(
    lastEnd.getFullYear(),
    lastEnd.getMonth(),
    lastEnd.getDate() + 1,
    12,
  );
}
