'use client';

import { Button } from '@op/sense/Button';
import { Field, FieldError, FieldLabel } from '@op/sense/Field';
import { Input } from '@op/sense/Input';
import { OptionBox } from '@op/sense/OptionBox';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import { type ReactNode, useId, useState } from 'react';
import { z } from 'zod';

import { useTranslations } from '@/lib/i18n';

import type { StepProps } from '../MultiStepForm';
import { FormContainer } from '../form/FormContainer';
import { FormHeader } from '../form/FormHeader';
import { useOnboardingFormStore } from './useOnboardingFormStore';

export const VisibilityStep = ({ onNext }: StepProps): ReactNode => {
  const t = useTranslations();
  const tSettings = useTranslations('settings');
  const personalDetails = useOnboardingFormStore((s) => s.personalDetails);
  const setPersonalDetails = useOnboardingFormStore(
    (s) => s.setPersonalDetails,
  );

  const nameOptionId = useId();
  const anonymousOptionId = useId();
  const nameFieldId = useId();

  const [mode, setMode] = useState<'name' | 'anonymous'>(
    personalDetails?.mode === 'anonymous' ? 'anonymous' : 'name',
  );
  const [fullName, setFullName] = useState<string>(
    personalDetails?.fullName ?? '',
  );
  const [nameError, setNameError] = useState<string | undefined>();

  const submit = () => {
    if (mode === 'name') {
      const issue = fullNameIssue(fullName);
      if (issue) {
        setNameError(
          issue === 'required'
            ? t('onboarding.fullNameRequired')
            : t('onboarding.fullNameTooLong'),
        );
        return;
      }
    }
    const trimmed = fullName.trim();
    const value = { mode, fullName: mode === 'name' ? trimmed : undefined };
    setPersonalDetails(value);
    onNext(value);
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <FormContainer className="max-w-lg">
        <FormHeader text={t('onboarding.visibilityTitle')}>
          {t('onboarding.visibilitySubtitle')}
        </FormHeader>

        <RadioGroup
          value={mode}
          onValueChange={(value) => {
            if (value === 'name' || value === 'anonymous') {
              setMode(value);
              setNameError(undefined);
            }
          }}
          aria-label={t('onboarding.visibilityTitle')}
          className="gap-4"
        >
          <OptionBox
            htmlFor={nameOptionId}
            control={<RadioGroupItem id={nameOptionId} value="name" />}
            label={tSettings('showNameOption')}
            description={tSettings('showNameHint')}
            className="rounded-xl p-4"
          />
          {mode === 'name' ? (
            <NameField
              id={nameFieldId}
              value={fullName}
              error={nameError}
              onChange={(value) => {
                setFullName(value);
                setNameError(undefined);
              }}
            />
          ) : null}
          <OptionBox
            htmlFor={anonymousOptionId}
            control={
              <RadioGroupItem id={anonymousOptionId} value="anonymous" />
            }
            label={tSettings('stayAnonymousOption')}
            description={t('onboarding.stayAnonymousHint')}
            className="rounded-xl p-4"
          />
        </RadioGroup>

        <Button type="submit" className="w-full">
          {t('Continue')}
        </Button>
      </FormContainer>
    </form>
  );
};

export const MAX_FULL_NAME_LENGTH = 200;

export const validator = z
  .object({
    mode: z.enum(['name', 'anonymous']),
    fullName: z.string().optional(),
  })
  .refine(
    (v) => v.mode === 'anonymous' || fullNameIssue(v.fullName ?? '') === null,
    { path: ['fullName'] },
  );

export const fullNameIssue = (value: string): 'required' | 'tooLong' | null => {
  const trimmed = value.trim();
  if (!trimmed) {
    return 'required';
  }
  if (trimmed.length > MAX_FULL_NAME_LENGTH) {
    return 'tooLong';
  }
  return null;
};

const NameField = ({
  id,
  value,
  error,
  onChange,
}: {
  id: string;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) => {
  const t = useTranslations();
  return (
    <Field className="ps-10">
      <FieldLabel htmlFor={id}>{t('onboarding.fullNameLabel')}</FieldLabel>
      <Input
        id={id}
        value={value}
        placeholder={t('onboarding.fullNamePlaceholder')}
        autoComplete="name"
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
};
