'use client';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

export const LABEL_ERRORS: readonly TranslationKey[] = [
  'decisions.processBuilder.fieldLabelRequiredError',
  'decisions.processBuilder.criterionLabelRequiredError',
];

export const CHOICE_ERRORS: readonly TranslationKey[] = [
  'decisions.processBuilder.optionsMinimumError',
  'decisions.processBuilder.optionsEmptyError',
  'decisions.processBuilder.categoryOptionsRequiredError',
  'decisions.processBuilder.categoryOptionsDuplicateError',
];

/**
 * The errors of one part of a field, shown under the control they are about.
 * `errors` is undefined until a save attempt reveals them. The region mounts
 * already filled, so the reveal itself stays quiet and the save's own message
 * is heard; a change after that is announced.
 */
export function AdminFieldErrors({
  id,
  errors,
}: {
  id: string;
  errors: readonly TranslationKey[] | undefined;
}) {
  const t = useTranslations();

  if (!errors) {
    return null;
  }

  return (
    <div
      id={id}
      aria-live="polite"
      className="flex flex-col gap-1 text-destructive empty:sr-only"
    >
      {errors.map((error) => (
        <p key={error}>{t(error)}</p>
      ))}
    </div>
  );
}

export function pickErrors(
  errors: readonly TranslationKey[] | undefined,
  keys: readonly TranslationKey[],
): TranslationKey[] | undefined {
  return errors?.filter((error) => keys.includes(error));
}

/** The aria attributes of a control whose `errors` are shown in `errorId`, kept with its other descriptions. */
export function getErrorAria(
  errorId: string,
  errors: readonly TranslationKey[] | undefined,
  ...describedBy: (string | false | undefined)[]
) {
  const hasErrors = Boolean(errors?.length);
  return {
    'aria-invalid': hasErrors || undefined,
    'aria-describedby':
      [hasErrors && errorId, ...describedBy].filter(Boolean).join(' ') ||
      undefined,
  };
}

/**
 * Focuses the first error in `container`: an invalid control, or a part of a
 * field marked `data-field-error`, where it takes the invalid input, or else
 * the first input or button.
 */
export function focusFirstFieldError(container: HTMLElement | null) {
  const match = container?.querySelector<HTMLElement>(
    '[data-field-error], [aria-invalid="true"]',
  );
  const target = match?.hasAttribute('data-field-error')
    ? (match.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      match.querySelector<HTMLElement>('input') ??
      match.querySelector<HTMLElement>('button'))
    : match;
  target?.focus();
  target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
}
