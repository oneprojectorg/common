'use client';

import { PROCESS_NAME_MIN_LENGTH } from '@op/common/client';
import { Field, FieldError, FieldLabel } from '@op/sense/Field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@op/sense/InputGroup';
import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { CharacterCounter } from '@/components/collaboration/CharacterCounter';

import { PROCESS_NAME_INPUT_MAX_LENGTH } from '../../processName';
import { StepHeading } from '../StepHeading';

const NAME_ID = 'process-name';
const NAME_ERROR_ID = 'process-name-error';
const NAME_COUNT_ID = 'process-name-count';
/** The counter stays hidden until the last ten characters, as on phase names. */
const NAME_COUNT_FROM = PROCESS_NAME_INPUT_MAX_LENGTH - 10;

export function NameAccessStep({
  name,
  onNameChange,
  onSubmit,
  disabled = false,
}: {
  name: string;
  onNameChange: (name: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
}) {
  const t = useTranslations('decisions.createWizard');
  const [hasBlurred, setHasBlurred] = useState(false);
  const isNameTooShort = name.trim().length < PROCESS_NAME_MIN_LENGTH;
  const showError = hasBlurred && isNameTooShort;
  const showsCount = name.length >= NAME_COUNT_FROM;
  const describedBy =
    [showsCount && NAME_COUNT_ID, showError && NAME_ERROR_ID]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <div className="flex flex-col gap-6">
      <StepHeading title={t('nameHeading')} />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          setHasBlurred(true);
          onSubmit();
        }}
      >
        <Field>
          <FieldLabel htmlFor={NAME_ID}>{t('nameLabel')}</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id={NAME_ID}
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
              onBlur={() => setHasBlurred(true)}
              placeholder={t('namePlaceholder')}
              maxLength={PROCESS_NAME_INPUT_MAX_LENGTH}
              disabled={disabled}
              dir="auto"
              aria-invalid={showError}
              aria-describedby={describedBy}
            />
            {showsCount ? (
              <InputGroupAddon align="inline-end">
                <CharacterCounter
                  id={NAME_COUNT_ID}
                  count={name.length}
                  max={PROCESS_NAME_INPUT_MAX_LENGTH}
                />
              </InputGroupAddon>
            ) : null}
          </InputGroup>
          <FieldError id={NAME_ERROR_ID}>
            {showError
              ? t('nameTooShort', { count: PROCESS_NAME_MIN_LENGTH })
              : null}
          </FieldError>
        </Field>
      </form>
    </div>
  );
}
