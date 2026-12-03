'use client';

import { format } from 'date-fns';
import * as React from 'react';
import { LuCalendar } from 'react-icons/lu';

import {
  getDateBounds,
  getPickerDateFormatter,
  isValidDate,
  parseTypedDate,
  type PickerLocaleProps,
  type PickerNumeralsProps,
} from '../../lib/dates';
import { cn } from '../../lib/utils';
import { useCalendarLocale } from '../CalendarLocaleProvider';
import { RequiredAsterisk } from '../RequiredAsterisk';
import { Button } from '../ui/button';
import { Calendar } from '../ui/calendar';
import { FieldDescription, FieldError, FieldLabel } from '../ui/field';
import { Input } from '../ui/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '../ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

interface DatePickerProps extends PickerLocaleProps {
  value?: Date;
  onChange?: (date: Date | undefined) => void;
  /** Earliest selectable day (inclusive). */
  minDate?: Date;
  /** Latest selectable day (inclusive). */
  maxDate?: Date;
  label?: React.ReactNode;
  description?: React.ReactNode;
  errorMessage?: React.ReactNode;
  placeholder?: string;
  /** Accessible name of the button that opens the calendar. */
  calendarLabel?: string;
  disabled?: boolean;
  /** Shows the value as a fixed record: focusable and announced, but it can't change and the calendar won't open. */
  readOnly?: boolean;
  required?: boolean;
  id?: string;
  className?: string;
}

function DatePicker({
  value,
  onChange,
  minDate,
  maxDate,
  label,
  description,
  errorMessage,
  placeholder = 'Select date',
  calendarLabel = 'Open calendar',
  disabled,
  readOnly,
  required,
  id,
  className,
  locale: localeProp,
  dir,
}: DatePickerProps) {
  const reactId = React.useId();
  const inputId = id ?? reactId;
  const { locale } = useCalendarLocale({ locale: localeProp });
  const date = isValidDate(value) ? value : undefined;

  const [open, setOpen] = React.useState(false);
  const [inputValue, setInputValue] = React.useState(() =>
    formatTypedDate(value, locale),
  );

  // Follow external value changes (calendar picks route through here too) —
  // but leave the text alone when it already parses to the incoming value:
  // that's our own onChange echoing back, and reformatting non-canonical
  // typed text ("7/4/2026") mid-keystroke would yank the cursor.
  React.useEffect(() => {
    setInputValue((current) =>
      parseTypedDate(current, locale)?.getTime() === value?.getTime()
        ? current
        : formatTypedDate(value, locale),
    );
  }, [value, locale]);

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    setInputValue(next);
    const parsed = parseTypedDate(next, locale);
    if (parsed) {
      onChange?.(parsed);
    }
  };

  // Reconcile on blur: canonicalize parseable text, reset garbage back to
  // the committed value so display and value can't diverge.
  const handleBlur = () => {
    setInputValue(
      formatTypedDate(parseTypedDate(inputValue, locale) ?? value, locale),
    );
  };

  return (
    <div
      data-slot="date-picker"
      className={cn('flex flex-col gap-1', className)}
    >
      {label ? (
        <FieldLabel htmlFor={inputId}>
          {label}
          {required ? <RequiredAsterisk /> : null}
        </FieldLabel>
      ) : null}
      <Popover open={open && !readOnly} onOpenChange={setOpen}>
        <InputGroup>
          <InputGroupInput
            id={inputId}
            value={inputValue}
            onChange={handleInputChange}
            onBlur={handleBlur}
            // No onClick open — clicking the input is for typing; the popup
            // would steal focus. Calendar opens via the icon or ArrowDown,
            // matching the upstream shadcn date-picker input example.
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' && !readOnly) {
                event.preventDefault();
                setOpen(true);
              }
            }}
            placeholder={placeholder}
            disabled={disabled}
            readOnly={readOnly}
            required={required}
            aria-invalid={errorMessage ? true : undefined}
          />
          {readOnly ? null : (
            <InputGroupAddon align="inline-end">
              <PopoverTrigger
                render={
                  <InputGroupButton
                    size="icon-sm"
                    aria-label={calendarLabel}
                    disabled={disabled}
                  />
                }
              >
                <LuCalendar />
              </PopoverTrigger>
            </InputGroupAddon>
          )}
        </InputGroup>
        {/* Portaled outside the .sense scope — re-scope so sense tokens apply. */}
        {/* End-aligned to the calendar icon, per the upstream input example. */}
        <PopoverContent
          align="end"
          alignOffset={-8}
          sideOffset={10}
          className="sense w-auto overflow-hidden p-0"
        >
          <Calendar
            mode="single"
            autoFocus
            selected={date}
            defaultMonth={date}
            disabled={getDateBounds(minDate, maxDate)}
            locale={locale}
            dir={dir}
            onSelect={(date) => {
              if (readOnly) {
                return;
              }
              onChange?.(date);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      {errorMessage ? <FieldError>{errorMessage}</FieldError> : null}
    </div>
  );
}

interface DatePickerButtonProps extends PickerLocaleProps, PickerNumeralsProps {
  value?: Date;
  onChange?: (date: Date | undefined) => void;
  /** Earliest selectable day (inclusive). */
  minDate?: Date;
  /** Latest selectable day (inclusive). */
  maxDate?: Date;
  label?: React.ReactNode;
  description?: React.ReactNode;
  errorMessage?: React.ReactNode;
  /** Button text while no date is selected. */
  placeholder?: string;
  /** Accessible name of the calendar popup, and of the field when there is no `label`. */
  calendarLabel?: string;
  disabled?: boolean;
  /** Shows the value as a fixed record: renders a read-only text field in place of the button, so it stays focusable and is announced as read-only. */
  readOnly?: boolean;
  required?: boolean;
  id?: string;
  className?: string;
}

/**
 * Calendar-only date picker: a button trigger, no free-text entry. Matches
 * the upstream shadcn "simple" date-picker example.
 */
function DatePickerButton({
  value,
  onChange,
  minDate,
  maxDate,
  label,
  description,
  errorMessage,
  placeholder = 'Pick a date',
  calendarLabel = 'Choose a date',
  disabled,
  readOnly,
  required,
  id,
  className,
  locale: localeProp,
  numerals: numeralsProp,
  dir,
}: DatePickerButtonProps) {
  const reactId = React.useId();
  const buttonId = id ?? reactId;
  const labelId = `${buttonId}-label`;
  const valueId = `${buttonId}-value`;
  const { locale, numerals } = useCalendarLocale({
    locale: localeProp,
    numerals: numeralsProp,
  });

  const [open, setOpen] = React.useState(false);
  const date = isValidDate(value) ? value : undefined;
  const valueText = date
    ? getPickerDateFormatter(locale, numerals, 'long').format(date)
    : '';

  return (
    <div
      data-slot="date-picker-button"
      className={cn('flex flex-col gap-1', className)}
    >
      {label ? (
        <FieldLabel id={labelId} htmlFor={buttonId}>
          {label}
          {required ? <RequiredAsterisk /> : null}
        </FieldLabel>
      ) : null}
      {readOnly ? (
        <Input
          id={buttonId}
          value={valueText}
          placeholder={placeholder}
          readOnly
          disabled={disabled}
          required={required}
          aria-invalid={errorMessage ? true : undefined}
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
                id={buttonId}
                variant="outline"
                disabled={disabled}
                aria-labelledby={`${labelId} ${valueId}`}
                aria-invalid={errorMessage ? true : undefined}
                className={cn(
                  'justify-start font-normal',
                  !date && 'text-muted-foreground',
                )}
              />
            }
          >
            <LuCalendar />
            <span id={valueId}>{valueText || placeholder}</span>
          </PopoverTrigger>
          {/* Portaled outside the .sense scope — re-scope so sense tokens apply. */}
          <PopoverContent
            align="start"
            aria-label={calendarLabel}
            className="sense w-auto p-0"
          >
            <Calendar
              mode="single"
              autoFocus
              selected={date}
              defaultMonth={date}
              disabled={getDateBounds(minDate, maxDate)}
              locale={locale}
              numerals={numerals}
              dir={dir}
              onSelect={(date) => {
                onChange?.(date);
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
      )}
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      {errorMessage ? <FieldError>{errorMessage}</FieldError> : null}
    </div>
  );
}

function formatTypedDate(
  date: Date | undefined,
  locale: PickerLocaleProps['locale'],
) {
  return isValidDate(date) ? format(date, 'P', { locale }) : '';
}

export { DatePicker, DatePickerButton };
