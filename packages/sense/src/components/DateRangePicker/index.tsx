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
  /** Muted button text after a start day that has no end day yet. */
  endPlaceholder?: string;
  /** Guidance for screen readers while no day is picked. */
  startPrompt?: string;
  /** Guidance for screen readers once the start day is picked. */
  endPrompt?: string;
  /** Accessible name of the field and the calendar popup when there is no `label`. */
  calendarLabel?: string;
  disabled?: boolean;
  /** Shows the range as a fixed record: renders a read-only text field in place of the button, so it stays focusable and is announced as read-only. */
  readOnly?: boolean;
  required?: boolean;
  /**
   * `complete`: the first click only sets the start; the second sets the end,
   * `onChange` runs with both days in order and the popover closes. Picking one
   * day twice gives a one-day range, and so does closing after one click.
   * Reopening on a half-picked range (one saved without an end) makes the next
   * click its end.
   * `live`: each click calls `onChange` with the range so far, and the popover
   * stays open.
   */
  selection?: 'complete' | 'live';
  /** The month the calendar opens on while no day is picked. */
  defaultMonth?: Date;
  /** Ids of a label outside the picker. It names the trigger and the popup in place of `label`. */
  'aria-labelledby'?: string;
  /** Ids of hints outside the picker, announced with the trigger. */
  'aria-describedby'?: string;
  id?: string;
  className?: string;
}

/** Picks a start and an end day from a two-month calendar in a popover. */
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
  endPlaceholder = 'pick an end date',
  startPrompt = 'Pick a start date',
  endPrompt = 'Now pick an end date',
  calendarLabel = 'Choose a date range',
  disabled,
  readOnly,
  required,
  selection = 'complete',
  defaultMonth,
  'aria-labelledby': labelledBy,
  'aria-describedby': outsideDescribedBy,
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
  const [pendingStart, setPendingStart] = React.useState<Date>();
  const [hoveredDay, setHoveredDay] = React.useState<Date>();

  const { locale, numerals } = useCalendarLocale({
    locale: localeProp,
    numerals: numeralsProp,
  });
  const range = validRange(value);
  const rangeText = formatRange(range, locale, numerals);
  const shownRange = pendingStart ? { from: pendingStart } : range;
  const isHalfPicked = Boolean(range?.from && !range.to);
  const guidance = pendingStart
    ? endPrompt
    : range?.from && range.to
      ? rangeText
      : startPrompt;
  // Hovering the start day itself previews nothing.
  const preview =
    pendingStart && hoveredDay && !isSameDay(pendingStart, hoveredDay)
      ? betweenDays(pendingStart, hoveredDay)
      : null;
  const nameId = labelledBy ?? labelId;
  const hasName = Boolean(label || labelledBy);
  const describedBy =
    [
      outsideDescribedBy,
      description ? descriptionId : null,
      errorMessage ? errorId : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  const close = () => {
    setOpen(false);
    setPendingStart(undefined);
    setHoveredDay(undefined);
  };

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setOpen(true);
      // A half-picked range reopens waiting for its end.
      setPendingStart(
        selection === 'complete' && isHalfPicked ? range?.from : undefined,
      );
      return;
    }
    if (
      pendingStart &&
      !(isHalfPicked && range?.from && isSameDay(pendingStart, range.from))
    ) {
      // One day picked and the calendar left: the phase runs that one day.
      onChange?.({ from: pendingStart, to: pendingStart });
    }
    close();
  };

  const handleSelect = (next: DateRange | undefined, day: Date) => {
    if (selection === 'live') {
      onChange?.(next);
      return;
    }
    if (!pendingStart) {
      setPendingStart(day);
      return;
    }
    onChange?.(next);
    close();
  };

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
          aria-labelledby={labelledBy}
          aria-label={hasName ? undefined : calendarLabel}
        />
      ) : (
        <Popover open={open} onOpenChange={handleOpenChange}>
          {hasName ? null : (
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
                aria-labelledby={`${nameId} ${valueId}`}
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
            <span id={valueId} className="min-w-0 truncate">
              {isHalfPicked && range?.from ? (
                <>
                  {`${formatDay(range.from, locale, numerals)} – `}
                  <span className="text-muted-foreground">
                    {endPlaceholder}
                  </span>
                </>
              ) : (
                rangeText || placeholder
              )}
            </span>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            aria-labelledby={nameId}
            className="w-auto p-0"
          >
            <Calendar
              mode="range"
              autoFocus
              numberOfMonths={2}
              selected={shownRange}
              defaultMonth={range?.from ?? range?.to ?? defaultMonth}
              onSelect={handleSelect}
              disabled={getDateBounds(minDate, maxDate)}
              locale={locale}
              numerals={numerals}
              dir={dir}
              // Shades the days between the picked start and the hovered day.
              modifiers={preview ? { preview } : undefined}
              modifiersClassNames={{
                preview: 'bg-accent [--cell-radius:0]',
              }}
              onDayMouseEnter={(day) => {
                if (
                  pendingStart &&
                  !(hoveredDay && isSameDay(day, hoveredDay))
                ) {
                  setHoveredDay(day);
                }
              }}
              // DayPicker renders the footer as a polite live region. It is
              // read out, not shown: the highlighted days already show the step.
              footer={<span className="sr-only">{guidance}</span>}
            />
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

/** The days strictly between two days, in either order. */
function betweenDays(a: Date, b: Date) {
  return a < b ? { after: a, before: b } : { after: b, before: a };
}

function isSameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatDay(
  day: Date,
  locale: PickerLocaleProps['locale'],
  numerals: PickerNumeralsProps['numerals'],
) {
  return getPickerDateFormatter(locale, numerals, 'medium').format(day);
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
