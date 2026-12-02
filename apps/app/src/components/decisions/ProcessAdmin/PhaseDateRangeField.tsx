'use client';

import { formatDateRange } from '@/utils/formatting';
import { Button } from '@op/sense/Button';
import { Calendar } from '@op/sense/Calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@op/sense/Popover';
import { cn } from '@op/sense/lib/utils';
import { useLocale } from 'next-intl';
import { useId, useState } from 'react';
import { LuCalendar } from 'react-icons/lu';

import type { PhaseWindow } from './usePhaseDraft';

export function PhaseDateRangeField({
  labelId,
  placeholder,
  value,
  saved,
  earlierWindows,
  single = false,
  disabled = false,
  onChange,
}: {
  labelId: string;
  placeholder: string;
  value: PhaseWindow;
  saved: PhaseWindow;
  earlierWindows: PhaseWindow[];
  single?: boolean;
  disabled?: boolean;
  onChange: (value: PhaseWindow) => void;
}) {
  const locale = useLocale();
  const [isOpen, setIsOpen] = useState(false);
  const [rangeStart, setRangeStart] = useState<Date | null>(null);
  const buttonId = useId();

  const start = toCalendarDay(value.startDate);
  const end = toCalendarDay(value.endDate);
  const firstFree = getFirstFreeDay(earlierWindows);
  const beforeFirstFree = firstFree && { before: firstFree };
  const text = single
    ? formatDateRange(value.startDate ?? value.endDate, undefined, locale)
    : formatDateRange(value.startDate, value.endDate, locale);

  const commit = (from: Date, to: Date) => {
    // Picking the saved days again restores their stored times, so the window is no longer an edit.
    const isSaved = hasDays(saved, from, to, single);
    const isUnchanged = hasDays(value, from, to, single);
    onChange(
      isSaved
        ? saved
        : isUnchanged
          ? value
          : { startDate: toStoredStart(from), endDate: toStoredEnd(to) },
    );
    setRangeStart(null);
    setIsOpen(false);
  };

  return (
    <Popover
      open={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open);
        setRangeStart(null);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            id={buttonId}
            aria-labelledby={`${labelId} ${buttonId}`}
            disabled={disabled}
            className={cn(
              'w-full justify-start font-normal',
              !text && 'text-muted-foreground',
            )}
          />
        }
      >
        <LuCalendar aria-hidden />
        {text || placeholder}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-labelledby={labelId}
        className="w-auto p-0"
      >
        {single ? (
          <Calendar
            mode="single"
            required
            selected={start ?? end}
            defaultMonth={start ?? end ?? firstFree}
            disabled={beforeFirstFree}
            onSelect={(date) => {
              if (date) {
                commit(date, date);
              }
            }}
          />
        ) : (
          <Calendar
            mode="range"
            numberOfMonths={2}
            selected={
              rangeStart
                ? { from: rangeStart, to: undefined }
                : { from: start, to: end }
            }
            defaultMonth={start ?? firstFree}
            disabled={beforeFirstFree}
            onSelect={(_range, day) => {
              if (!rangeStart) {
                setRangeStart(day);
                return;
              }
              if (day < rangeStart) {
                commit(day, rangeStart);
              } else {
                commit(rangeStart, day);
              }
            }}
          />
        )}
      </PopoverContent>
    </Popover>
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

/** A results window shows one day, its start or else its end, so only that day is compared. */
function hasDays(
  window: PhaseWindow,
  from: Date,
  to: Date,
  single: boolean,
): boolean {
  const start = toCalendarDay(window.startDate);
  const end = toCalendarDay(window.endDate);
  if (single) {
    const day = start ?? end;
    return !!day && isSameDay(from, day);
  }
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
