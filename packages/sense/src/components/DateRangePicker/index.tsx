'use client';

import { isSameDay } from 'date-fns';
import * as React from 'react';
import { LuArrowRight, LuCalendar } from 'react-icons/lu';

import {
  getDateBounds,
  getDaysBetween,
  getPickerDateFormatter,
  isValidDate,
  isWithinDateBounds,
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
   * `complete`: the first click sets the start and the second the end, then
   * `onChange` runs with both days in order and the popover closes. Closing
   * after one click runs `onChange` with `{ from }`; reopening on a value with
   * no end makes the next click finish the range, before or after the start.
   * `live`: each click calls `onChange` with the range so far, and the popover
   * stays open.
   */
  selection?: 'complete' | 'live';
  /** The month the calendar opens on while no day is picked. */
  defaultMonth?: Date;
  /** Whether the calendar is open. Pass it with `onOpenChange` to open the calendar from elsewhere on the page; leave both out and the picker keeps its own state. Only the picker closes the calendar: closing it through this prop skips the cleanup that keeps a start picked by one click. */
  open?: boolean;
  /** Runs when the calendar opens or closes, from the trigger, a dismissal or a completed range. */
  onOpenChange?: (open: boolean) => void;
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
  open: openProp,
  onOpenChange,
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
  const guidanceId = `${controlId}-guidance`;

  const [openState, setOpenState] = React.useState(false);
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };
  const [pickedStart, setPickedStart] = React.useState<Date>();
  const [hoveredDay, setHoveredDay] = React.useState<Date>();

  const { locale, numerals } = useCalendarLocale({
    locale: localeProp,
    numerals: numeralsProp,
  });
  const range = validRange(value);
  const rangeText = formatRange(range, locale, numerals);
  const isHalfPicked = Boolean(range?.from && !range.to);
  const keepInBounds = (day: Date | undefined) =>
    day && isWithinDateBounds({ day, minDate, maxDate }) ? day : undefined;
  const isResuming = open && selection === 'complete' && isHalfPicked;
  const savedStart = isResuming ? keepInBounds(range?.from) : undefined;
  const pendingStart = keepInBounds(pickedStart) ?? savedStart;
  const calendarRange = pendingStart
    ? { from: pendingStart }
    : isResuming
      ? undefined
      : range;
  const shownStart = open
    ? pendingStart
    : isHalfPicked
      ? range?.from
      : undefined;
  const hasShownDays = Boolean(shownStart || (!isHalfPicked && range?.to));
  const guidance = pendingStart
    ? endPrompt
    : range?.from && range.to
      ? rangeText
      : startPrompt;
  const preview =
    pendingStart && hoveredDay && !isSameDay(pendingStart, hoveredDay)
      ? getDaysBetween(pendingStart, hoveredDay)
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
    setPickedStart(undefined);
    setHoveredDay(undefined);
  };

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setOpen(true);
      return;
    }
    const start = keepInBounds(pickedStart);
    if (start) {
      onChange?.({ from: start, to: undefined });
    }
    close();
  };

  const handleSelect = (next: DateRange | undefined, day: Date) => {
    if (selection === 'live') {
      onChange?.(next);
      return;
    }
    if (!pendingStart) {
      setPickedStart(day);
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
                  'h-auto min-h-11 justify-start py-2 font-normal whitespace-normal',
                  !hasShownDays && 'text-muted-foreground',
                )}
              />
            }
          >
            <LuCalendar />
            <span id={valueId} dir={dir} className="min-w-0 text-start">
              <TriggerText
                start={shownStart}
                range={range}
                placeholder={placeholder}
                endPlaceholder={endPlaceholder}
                locale={locale}
                numerals={numerals}
              />
            </span>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            aria-labelledby={nameId}
            aria-describedby={guidanceId}
            className="w-auto p-0"
          >
            <Calendar
              mode="range"
              autoFocus
              numberOfMonths={2}
              selected={calendarRange}
              defaultMonth={
                calendarRange?.from ?? calendarRange?.to ?? defaultMonth
              }
              onSelect={handleSelect}
              disabled={getDateBounds(minDate, maxDate)}
              locale={locale}
              numerals={numerals}
              dir={dir}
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
              onDayMouseLeave={() => setHoveredDay(undefined)}
              // DayPicker announces the footer; it is not shown.
              footer={
                <span id={guidanceId} className="sr-only">
                  {guidance}
                </span>
              }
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

function TriggerText({
  start,
  range,
  placeholder,
  endPlaceholder,
  locale,
  numerals,
}: {
  start: Date | undefined;
  range: DateRange | undefined;
  placeholder: string;
  endPlaceholder: string;
  locale: PickerLocaleProps['locale'];
  numerals: PickerNumeralsProps['numerals'];
}) {
  if (start) {
    return (
      <>
        {formatDay(start, locale, numerals)}
        <RangeArrow />
        <span className="text-muted-foreground">{endPlaceholder}</span>
      </>
    );
  }
  const from = range?.from;
  const to = range?.to;
  if (from && to) {
    return (
      <RangeWithArrow from={from} to={to} locale={locale} numerals={numerals} />
    );
  }
  if (to) {
    return formatDay(to, locale, numerals);
  }
  return placeholder;
}

/** The locale's range text, with the arrow in place of its dash. */
function RangeWithArrow({
  from,
  to,
  locale,
  numerals,
}: {
  from: Date;
  to: Date;
  locale: PickerLocaleProps['locale'];
  numerals: PickerNumeralsProps['numerals'];
}) {
  const parts = getPickerDateFormatter(
    locale,
    numerals,
    'medium',
  ).formatRangeToParts(from, to);
  const separator = parts.findIndex(
    (part) =>
      part.type === 'literal' &&
      part.source === 'shared' &&
      RANGE_DASH.test(part.value),
  );
  if (separator === -1) {
    return joinParts(parts);
  }
  const [before = '', after = ''] =
    parts[separator]?.value.split(RANGE_DASH) ?? [];
  return (
    <>
      {joinParts(parts.slice(0, separator)) + before}
      <RangeArrow />
      {after + joinParts(parts.slice(separator + 1))}
    </>
  );
}

function joinParts(parts: Intl.DateTimeRangeFormatPart[]) {
  return parts.map((part) => part.value).join('');
}

const RANGE_DASH = /\s*[–—-]\s*/;

/** The dash is read out between the two days; the arrow only shows. */
function RangeArrow() {
  return (
    <>
      <span className="sr-only"> – </span>
      <LuArrowRight
        aria-hidden
        className="mx-1 inline align-middle rtl:-scale-x-100"
      />
    </>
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
    return `${formatter.format(from)} – …`;
  }
  return formatter.format(to);
}

export { DateRangePicker };
export type { DateRangePickerProps, DateRange };
