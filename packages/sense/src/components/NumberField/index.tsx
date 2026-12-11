'use client';

import * as React from 'react';

import { toLatinDigits } from '../../lib/digits';
import { cn } from '../../lib/utils';
import { RequiredAsterisk } from '../RequiredAsterisk';
import { FieldDescription, FieldError, FieldLabel } from '../ui/field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '../ui/input-group';

interface NumberFieldProps extends Omit<
  React.ComponentProps<'input'>,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'onInput'
> {
  value?: number | null;
  defaultValue?: number | null;
  onChange?: (value: number | null) => void;
  onInput?: (value: number | null) => void;
  /** Minimum allowed value. Validated on blur with a built-in message. */
  minValue?: number;
  /** Maximum allowed value. Validated on blur with a built-in message. */
  maxValue?: number;
  label?: React.ReactNode;
  description?: React.ReactNode;
  /**
   * External error message. Takes precedence over min/max messages. It is
   * announced at once (`role="alert"`). To show an error elsewhere instead,
   * leave this out and pass `aria-invalid` and `aria-describedby`.
   */
  errorMessage?: React.ReactNode;
  /** Static text rendered at the inline start of the input (e.g. "$"). */
  prefixText?: string;
  className?: string;
  /** Classes for the input and its prefix. */
  inputGroupClassName?: string;
}

function NumberField({
  value,
  defaultValue,
  onChange,
  onInput,
  minValue,
  maxValue,
  label,
  description,
  errorMessage,
  prefixText,
  required,
  disabled,
  id,
  className,
  inputGroupClassName,
  onBlur,
  'aria-describedby': ariaDescribedBy,
  ...inputProps
}: NumberFieldProps) {
  const reactId = React.useId();
  const inputId = id ?? reactId;
  const descriptionId = `${inputId}-description`;
  const errorId = `${inputId}-error`;

  const [displayValue, setDisplayValue] = React.useState(() =>
    formatValue(value ?? defaultValue),
  );
  const [boundsError, setBoundsError] = React.useState<string | null>(null);

  // Follow external value changes when controlled — but leave the display
  // alone when it already parses to the incoming value: that's our own
  // onChange echoing back, and reformatting it would disturb in-progress
  // typing (e.g. a trailing decimal point).
  React.useEffect(() => {
    if (value === undefined) {
      return;
    }
    setDisplayValue((current) =>
      parseNumericValue(current) === value ? current : formatValue(value),
    );
  }, [value]);

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const filtered = filterNumericInput(event.target.value);
    const numeric = parseNumericValue(filtered);

    setDisplayValue(filtered);
    onChange?.(numeric);
    onInput?.(numeric);

    // Clear the bounds error as soon as the value becomes valid.
    if (boundsError && !validateBounds(numeric, minValue, maxValue)) {
      setBoundsError(null);
    }
  };

  const handleBlur = (event: React.FocusEvent<HTMLInputElement>) => {
    const numeric = parseNumericValue(displayValue);
    setBoundsError(validateBounds(numeric, minValue, maxValue));

    // Canonicalize on blur ("00003" → "3", "5." → "5"). toPlainString never
    // emits scientific notation, so extreme magnitudes stay round-trippable
    // through filterNumericInput (which would strip an "e"). A box that parses
    // to nothing ("", "-", ".") falls back to the value we're controlled by, so
    // it never shows text that disagrees with the caller's state.
    setDisplayValue(formatValue(numeric ?? value));

    onBlur?.(event);
  };

  const resolvedError = errorMessage ?? boundsError;
  const describedBy =
    [
      ariaDescribedBy,
      description ? descriptionId : null,
      resolvedError ? errorId : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <div
      data-slot="number-field"
      className={cn('flex flex-col gap-1', className)}
    >
      {label ? (
        <FieldLabel htmlFor={inputId}>
          {label}
          {required ? <RequiredAsterisk /> : null}
        </FieldLabel>
      ) : null}
      <InputGroup className={inputGroupClassName}>
        {prefixText ? (
          <InputGroupAddon align="inline-start">
            <InputGroupText>{prefixText}</InputGroupText>
          </InputGroupAddon>
        ) : null}
        <InputGroupInput
          {...inputProps}
          id={inputId}
          type="text"
          inputMode="decimal"
          // Numeric content is always rendered as ASCII (see normalizeDigits),
          // so the input stays LTR even in RTL locales.
          dir="ltr"
          value={displayValue}
          onChange={handleChange}
          onBlur={handleBlur}
          required={required}
          disabled={disabled}
          aria-invalid={resolvedError ? true : inputProps['aria-invalid']}
          aria-describedby={describedBy}
        />
      </InputGroup>
      {description ? (
        <FieldDescription id={descriptionId}>{description}</FieldDescription>
      ) : null}
      {resolvedError ? (
        <FieldError id={errorId}>{resolvedError}</FieldError>
      ) : null}
    </div>
  );
}

// Arabic decimal/thousands separators map to `.`/``.
function normalizeDigits(value: string) {
  return toLatinDigits(value)
    .replace(/٫/g, '.') // Arabic decimal separator
    .replace(/٬/g, ''); // Arabic thousands separator
}

function filterNumericInput(value: string) {
  return normalizeDigits(value)
    .replace(/[^0-9.-]/g, '') // Keep only digits, minus, and decimal
    .replace(/(?!^)-/g, '') // Remove minus signs that aren't at the beginning
    .replace(/\.(?=.*\.)/g, ''); // Remove decimal points except the last one
}

// Render a number as plain digits, never scientific notation — toString()
// flips to "1e21"/"1e-7" at the extremes, and filterNumericInput would strip
// the "e" and corrupt the value on the next parse ("1e-7" → 17).
// Intl caps at 20 fraction digits, so |n| < 1e-21 rounds to "0".
function toPlainString(n: number) {
  return n.toLocaleString('en-US', {
    useGrouping: false,
    maximumFractionDigits: 20,
  });
}

function formatValue(value: number | null | undefined) {
  return value == null ? '' : toPlainString(value);
}

function parseNumericValue(value: string) {
  const filtered = filterNumericInput(value);
  if (filtered === '' || filtered === '-') {
    return null;
  }
  const parsed = parseFloat(filtered);
  return isNaN(parsed) ? null : parsed;
}

function validateBounds(
  numericValue: number | null,
  minValue?: number,
  maxValue?: number,
): string | null {
  if (numericValue === null) {
    return null;
  }
  if (maxValue !== undefined && numericValue > maxValue) {
    return `Must be at most ${maxValue.toLocaleString()}`;
  }
  if (minValue !== undefined && numericValue < minValue) {
    return `Must be at least ${minValue.toLocaleString()}`;
  }
  return null;
}

export { NumberField };
