'use client';

import { formatDate, formatDateRange } from '@/utils/formatting';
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
  earlierWindows,
  single = false,
  disabled = false,
  onChange,
}: {
  labelId: string;
  placeholder: string;
  value: PhaseWindow;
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
  const taken = getTakenRanges(earlierWindows);
  const firstFree = getFirstFreeDay(earlierWindows);
  const text = single
    ? value.startDate || value.endDate
      ? formatDate(value.startDate ?? value.endDate, locale, {
          month: 'short',
          day: 'numeric',
        })
      : ''
    : formatDateRange(value.startDate, value.endDate, locale);

  const commit = (from: Date, to: Date) => {
    onChange({ startDate: toStoredDay(from), endDate: toStoredDay(to) });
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
      <PopoverContent align="start" className="w-auto p-0">
        {single ? (
          <Calendar
            mode="single"
            selected={start ?? end}
            defaultMonth={start ?? end ?? firstFree}
            disabled={taken}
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
            disabled={taken}
            onSelect={(_range, day) => {
              if (!rangeStart) {
                setRangeStart(day);
                return;
              }
              const [from, to] =
                day < rangeStart ? [day, rangeStart] : [rangeStart, day];
              // A window cannot run across an earlier phase's, so that click starts a new one.
              if (
                taken.some((window) => window.from <= to && window.to >= from)
              ) {
                setRangeStart(day);
                return;
              }
              commit(from, to);
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Stored days are UTC midnight; noon local keeps the calendar on the same day in every time zone. */
export function toCalendarDay(stored: string | undefined): Date | undefined {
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

export function toStoredDay(day: Date): string {
  return new Date(
    Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()),
  ).toISOString();
}

function getTakenRanges(windows: PhaseWindow[]): { from: Date; to: Date }[] {
  return windows.flatMap((window) => {
    const from = toCalendarDay(window.startDate);
    const to = toCalendarDay(window.endDate);
    return from && to ? [{ from, to }] : [];
  });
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
