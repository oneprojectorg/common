'use client';

import * as React from 'react';
import { LuCalendar } from 'react-icons/lu';

import {
  getDateBounds,
  getPickerDateFormatter,
  isValidDate,
  type PickerLocaleProps,
  type PickerNumeralsProps,
} from '../../lib/dates';
import { cn } from '../../lib/utils';
import { useCalendarLocale } from '../CalendarLocaleProvider';
import { RequiredAsterisk } from '../RequiredAsterisk';
import { Button } from '../ui/button';
import { Calendar, type DateRange } from '../ui/calendar';
import { FieldDescription, FieldError, FieldLabel } from '../ui/field';
import { Input } from '../ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

interface DateRangePickerProps extends PickerLocaleProps, PickerNumeralsProps {
  value?: DateRange;
  onChange?: (range: DateRange | undefined) => void;
  /** Earliest selectable day (inclusive). */
  minDate?: Date;
  /** Latest selectable day (inclusive). */
  maxDate?: Date;
  label?: React.ReactNode;
  description?: React.ReactNode;
  errorMessage?: React.ReactNode;
  /** Button text while no day is selected. */
  placeholder?: string;
  /** Accessible name of the field and the calendar popup when there is no `label`. */
  calendarLabel?: string;
  disabled?: boolean;
  /** Shows the range as a fixed record: renders a read-only text field in place of the button, so it stays focusable and is announced as read-only. */
  readOnly?: boolean;
  required?: boolean;
  id?: string;
  className?: string;
}

/**
 * Picks a start and an end day from a two-month calendar in a popover. Each
 * click calls `onChange` with the range so far; the popover stays open.
 */
function DateRangePicker({
  value,
  onChange,
  minDate,
  maxDate,
  locale: localeProp,
  numerals: numeralsProp,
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

  const [open, setOpen] = React.useState(false);

  const { locale, numerals } = useCalendarLocale({
    locale: localeProp,
    numerals: numeralsProp,
  });
  const range = validRange(value);
  const rangeText = formatRange(range, locale, numerals);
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
          aria-label={label ? undefined : calendarLabel}
        />
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          {label ? null : (
            <span id={labelId} hidden>
              {calendarLabel}
            </span>
          )}
          <PopoverTrigger
            render={
              <Button
                id={controlId}
                variant="outline"
                disabled={disabled}
                aria-labelledby={`${labelId} ${valueId}`}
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
            aria-labelledby={labelId}
            className="w-auto p-0"
          >
            <Calendar
              mode="range"
              numberOfMonths={2}
              selected={range}
              defaultMonth={range?.from ?? range?.to}
              onSelect={onChange}
              disabled={getDateBounds(minDate, maxDate)}
              locale={locale}
              numerals={numerals}
              dir={dir}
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

function validRange(range: DateRange | undefined): DateRange | undefined {
  if (!range) {
    return undefined;
  }
  return {
    from: isValidDate(range.from) ? range.from : undefined,
    to: isValidDate(range.to) ? range.to : undefined,
  };
}

function formatRange(
  range: DateRange | undefined,
  locale: PickerLocaleProps['locale'],
  numerals: PickerNumeralsProps['numerals'],
) {
  const from = range?.from;
  const to = range?.to;
  if (!from && !to) {
    return '';
  }
  const formatter = getPickerDateFormatter(locale, numerals, 'medium');

  if (from && to) {
    return formatter.formatRange(from, to);
  }
  if (from) {
    return `${formatter.format(from)} –`;
  }
  return formatter.format(to);
}

export { DateRangePicker };
export type { DateRangePickerProps, DateRange };
