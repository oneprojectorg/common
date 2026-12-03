'use client';

import { OptionBox } from '@op/sense/OptionBox';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import { useId } from 'react';
import { LuGlobe, LuLink } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

interface ProcessAdminVisibilityOptionsProps {
  isPrivate: boolean;
  onChange: (isPrivate: boolean) => void;
  disabled?: boolean;
}

export function ProcessAdminVisibilityOptions({
  isPrivate,
  onChange,
  disabled,
}: ProcessAdminVisibilityOptionsProps) {
  const t = useTranslations('decisions.processAdmin');
  const optionId = useId();

  return (
    <RadioGroup
      value={isPrivate ? 'unlisted' : 'public'}
      aria-label={t('visibilitySection')}
      disabled={disabled}
      className="gap-3"
      onValueChange={(value) => onChange(value === 'unlisted')}
    >
      {[
        {
          value: 'public',
          Icon: LuGlobe,
          label: t('visibilityPublic'),
          hint: t('visibilityPublicHint'),
        },
        {
          value: 'unlisted',
          Icon: LuLink,
          label: t('visibilityUnlisted'),
          hint: t('visibilityUnlistedHint'),
        },
      ].map(({ value, Icon, label, hint }) => (
        <OptionBox
          key={value}
          htmlFor={`${optionId}-${value}`}
          control={<RadioGroupItem id={`${optionId}-${value}`} value={value} />}
          controlPlacement="end"
          label={
            <span className="flex items-center gap-2">
              <Icon className="size-4" aria-hidden />
              {label}
            </span>
          }
          description={hint}
          className="rounded-xl p-4"
        />
      ))}
    </RadioGroup>
  );
}
