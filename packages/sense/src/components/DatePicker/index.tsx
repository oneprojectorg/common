'use client';

import { format } from 'date-fns';
import * as React from 'react';
import type { Locale } from 'react-day-picker';
import { LuCalendar } from 'react-icons/lu';

import {
  getDateBounds,
  getPickerDateFormatter,
  parseTypedDate,
} from '../../lib/dates';
import { cn } from '../../lib/utils';
import { RequiredAsterisk } from '../RequiredAsterisk';
import { Button } from '../ui/button';
import { Calendar } from '../ui/calendar';
import { useDirection } from '../ui/direction';
import { FieldDescription, FieldError, FieldLabel } from '../ui/field';
import { Input } from '../ui/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '../ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

type Numerals = React.ComponentProps<typeof Calendar>['numerals'];

interface LocaleProps {
  /**
   * date-fns locale from `@op/sense/CalendarLocales`. Sets the month and
   * weekday names, the first day of the week and the date format. Somali has
   * no date-fns locale, so pass `enUS` for it.
   */
  locale?: Locale;
  /** Text and keyboard direction. Defaults to the nearest `DirectionProvider`. */
  dir?: 'ltr' | 'rtl';
}

interface DatePickerProps extends LocaleProps {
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
  disabled,
  readOnly,
  required,
  id,
  className,
  locale,
  dir,
}: DatePickerProps) {
  const reactId = React.useId();
  const inputId = id ?? reactId;

  const contextDir = useDirection();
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
                    aria-label="Open calendar"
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
            selected={value}
            defaultMonth={value}
            disabled={getDateBounds(minDate, maxDate)}
            locale={locale}
            dir={dir ?? contextDir}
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

interface DatePickerButtonProps extends LocaleProps {
  /** Digit set for the calendar and the button text, e.g. `arab` for Arabic-Indic digits. Latin when unset. */
  numerals?: Numerals;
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
  disabled,
  readOnly,
  required,
  id,
  className,
  locale,
  numerals,
  dir,
}: DatePickerButtonProps) {
  const reactId = React.useId();
  const buttonId = id ?? reactId;

  const contextDir = useDirection();
  const [open, setOpen] = React.useState(false);
  const valueText = value
    ? getPickerDateFormatter(locale, numerals, 'long').format(value)
    : '';

  return (
    <div
      data-slot="date-picker-button"
      className={cn('flex flex-col gap-1', className)}
    >
      {label ? (
        <FieldLabel htmlFor={buttonId}>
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
        />
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            render={
              <Button
                id={buttonId}
                variant="outline"
                disabled={disabled}
                aria-invalid={errorMessage ? true : undefined}
                className={cn(
                  'justify-start font-normal',
                  !value && 'text-muted-foreground',
                )}
              />
            }
          >
            <LuCalendar />
            {valueText || <span>{placeholder}</span>}
          </PopoverTrigger>
          {/* Portaled outside the .sense scope — re-scope so sense tokens apply. */}
          <PopoverContent align="start" className="sense w-auto p-0">
            <Calendar
              mode="single"
              selected={value}
              defaultMonth={value}
              disabled={getDateBounds(minDate, maxDate)}
              locale={locale}
              numerals={numerals}
              dir={dir ?? contextDir}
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

function formatTypedDate(date: Date | undefined, locale: Locale | undefined) {
  if (!date || isNaN(date.getTime())) {
    return '';
  }

  return format(date, 'P', { locale });
}

export { DatePicker, DatePickerButton };
