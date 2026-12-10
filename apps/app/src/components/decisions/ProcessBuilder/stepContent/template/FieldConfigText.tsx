'use client';

import { formatNumber } from '@/utils/formatting';
import { NumberField } from '@op/sense/NumberField';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import {
  AdminFieldErrors,
  getErrorAria,
  pickErrors,
} from '../../../ProcessAdmin/AdminFieldErrors';
import { DEFAULT_TEXT_FIELD_MAX_LENGTH } from '../../../proposalTemplate';
import type { FieldConfigProps } from './fieldRegistry';

// The character limit must be at least this many characters.
const MIN_CHAR_LIMIT = 1;
const LIMIT_ERROR: TranslationKey =
  'decisions.processBuilder.characterLimitInvalidError';

/**
 * Field config component for text fields.
 * Stores the character limit directly on the field schema as `maxLength`.
 */
export function FieldConfigText({
  field,
  fieldSchema,
  saveTimeErrors,
  onUpdateJsonSchema,
}: FieldConfigProps) {
  const t = useTranslations();
  const defaultMaxLength =
    field.fieldType === 'long_text'
      ? DEFAULT_TEXT_FIELD_MAX_LENGTH.long_text
      : DEFAULT_TEXT_FIELD_MAX_LENGTH.short_text;
  const value =
    typeof fieldSchema.maxLength === 'number'
      ? fieldSchema.maxLength
      : defaultMaxLength;
  const id = `text-char-limit-${field.id}`;
  const shownErrors = pickErrors(saveTimeErrors?.shown, [LIMIT_ERROR]);

  return (
    <div className="flex flex-col gap-1">
      <NumberField
        id={id}
        label={t('decisions.processBuilder.characterLimitLabel')}
        className="w-32"
        value={value}
        // Ignore the empty step: clearing the box used to write `undefined`,
        // which sent `value` back to the type's default and overwrote what was
        // being typed. The schema keeps the previous limit until a new number
        // replaces it, and the box restores it on blur if left empty.
        onChange={(next) => {
          if (next !== null) {
            onUpdateJsonSchema({ maxLength: next });
          }
        }}
        errorMessage={
          !saveTimeErrors && value < MIN_CHAR_LIMIT
            ? t('decisions.processBuilder.mustBeAtLeastError', {
                min: formatNumber(MIN_CHAR_LIMIT),
              })
            : undefined
        }
        {...getErrorAria(`${id}-shown-error`, shownErrors)}
      />
      <AdminFieldErrors id={`${id}-shown-error`} errors={shownErrors} />
    </div>
  );
}
