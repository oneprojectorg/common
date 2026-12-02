'use client';

import * as React from 'react';
import type { Locale } from 'react-day-picker';
import { LuCalendar } from 'react-icons/lu';

import { getDateBounds, getPickerDateFormatter } from '../../lib/dates';
import { cn } from '../../lib/utils';
import { RequiredAsterisk } from '../RequiredAsterisk';
import { Button } from '../ui/button';
import { Calendar, type DateRange } from '../ui/calendar';
import { useDirection } from '../ui/direction';
import { FieldDescription, FieldError, FieldLabel } from '../ui/field';
import { Input } from '../ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

type Numerals = React.ComponentProps<typeof Calendar>['numerals'];

interface DateRangePickerProps {
  value?: DateRange;
  onChange?: (range: DateRange | undefined) => void;
  /** Earliest selectable day (inclusive). */
  minDate?: Date;
  /** Latest selectable day (inclusive). */
  maxDate?: Date;
  /**
   * date-fns locale from `@op/sense/CalendarLocales`. Sets the month and
   * weekday names, the first day of the week and the trigger's date format.
   * Somali has no date-fns locale, so pass `enUS` for it.
   */
  locale?: Locale;
  /** Digit set for the calendar and the trigger, e.g. `arab` for Arabic-Indic digits. Latin when unset. */
  numerals?: Numerals;
  /** Text and keyboard direction. Defaults to the nearest `DirectionProvider`. */
  dir?: 'ltr' | 'rtl';
  label?: React.ReactNode;
  description?: React.ReactNode;
  errorMessage?: React.ReactNode;
  /** Button text while no day is selected. */
  placeholder?: string;
  /** Accessible name of the calendar popup when there is no `label`. */
  calendarLabel?: string;
  disabled?: boolean;
  /** Shows the range as a fixed record: renders a read-only text field in place of the button, so it stays focusable and is announced as read-only. */
  readOnly?: boolean;
  required?: boolean;
  id?: string;
  className?: string;
}

/**
 * Picks a start and an end day from a two-month calendar in a popover. The
 * upstream shadcn "Range Picker" date-picker example, with the locale and
 * direction wired through to the calendar and the trigger text.
 *
 * Each click on the calendar calls `onChange` with the range so far; the
 * popover stays open until the user dismisses it.
 */
function DateRangePicker({
  value,
  onChange,
  minDate,
  maxDate,
  locale,
  numerals,
  dir,
  label,
  description,
  errorMessage,
  placeholder = 'Pick a date range',
  calendarLabel = 'Choose a date range',
  disabled,
  readOnly,
  required,
  id,
  className,
}: DateRangePickerProps) {
  const reactId = React.useId();
  const controlId = id ?? reactId;
  const labelId = `${controlId}-label`;
  const valueId = `${controlId}-value`;
  const descriptionId = `${controlId}-description`;
  const errorId = `${controlId}-error`;

  const contextDir = useDirection();
  const [open, setOpen] = React.useState(false);

  const rangeText = formatRange(value, locale, numerals);
  const describedBy =
    [description ? descriptionId : null, errorMessage ? errorId : null]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <div
      data-slot="date-range-picker"
      className={cn('flex flex-col gap-1', className)}
    >
      {label ? (
        <FieldLabel id={labelId} htmlFor={controlId}>
          {label}
          {required ? <RequiredAsterisk /> : null}
        </FieldLabel>
      ) : null}
      {readOnly ? (
        <Input
          id={controlId}
          value={rangeText}
          placeholder={placeholder}
          readOnly
          disabled={disabled}
          required={required}
          aria-invalid={errorMessage ? true : undefined}
          aria-describedby={describedBy}
        />
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            render={
              <Button
                id={controlId}
                variant="outline"
                disabled={disabled}
                aria-labelledby={label ? `${labelId} ${valueId}` : undefined}
                aria-describedby={describedBy}
                aria-invalid={errorMessage ? true : undefined}
                className={cn(
                  'justify-start font-normal',
                  !rangeText && 'text-muted-foreground',
                )}
              />
            }
          >
            <LuCalendar />
            <span id={valueId}>{rangeText || placeholder}</span>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            aria-labelledby={label ? labelId : undefined}
            aria-label={label ? undefined : calendarLabel}
            className="w-auto p-0"
          >
            <Calendar
              mode="range"
              numberOfMonths={2}
              selected={value}
              defaultMonth={value?.from ?? value?.to}
              onSelect={(range) => onChange?.(range)}
              disabled={getDateBounds(minDate, maxDate)}
              locale={locale}
              numerals={numerals}
              dir={dir ?? contextDir}
            />
            <p className="sr-only" aria-live="polite">
              {rangeText}
            </p>
          </PopoverContent>
        </Popover>
      )}
      {description ? (
        <FieldDescription id={descriptionId}>{description}</FieldDescription>
      ) : null}
      {errorMessage ? (
        <FieldError id={errorId}>{errorMessage}</FieldError>
      ) : null}
    </div>
  );
}

function formatRange(
  range: DateRange | undefined,
  locale: Locale | undefined,
  numerals: Numerals,
) {
  const formatter = getPickerDateFormatter(locale, numerals, 'medium');
  const from = range?.from;
  const to = range?.to;

  if (from && to) {
    return formatter.formatRange(from, to);
  }
  if (from) {
    return `${formatter.format(from)} –`;
  }
  if (to) {
    return formatter.format(to);
  }
  return '';
}

export { DateRangePicker };
export type { DateRangePickerProps, DateRange };
