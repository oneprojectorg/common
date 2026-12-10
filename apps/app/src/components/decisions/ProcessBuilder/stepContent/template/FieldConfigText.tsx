'use client';

import { NumberField } from '@op/sense/NumberField';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import {
  AdminFieldErrors,
  pickErrors,
} from '../../../ProcessAdmin/AdminFieldErrors';
import {
  DEFAULT_TEXT_FIELD_MAX_LENGTH,
  isValidCharacterLimit,
} from '../../../proposalTemplate';
import type { FieldConfigProps } from './fieldRegistry';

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
  const shownErrors =
    saveTimeErrors && pickErrors(saveTimeErrors.shown, [LIMIT_ERROR]);
  const hasShownErrors = Boolean(shownErrors?.length);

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
          !saveTimeErrors && !isValidCharacterLimit(value)
            ? t(LIMIT_ERROR)
            : undefined
        }
        aria-invalid={hasShownErrors || undefined}
        aria-describedby={hasShownErrors ? `${id}-shown-error` : undefined}
      />
      {saveTimeErrors ? (
        <AdminFieldErrors id={`${id}-shown-error`} errors={shownErrors} />
      ) : null}
    </div>
  );
}
