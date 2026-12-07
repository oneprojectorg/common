'use client';

import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from '@op/sense/Field';
import { Switch } from '@op/sense/Switch';
import { type ReactNode, useId } from 'react';

import { useTranslations } from '@/lib/i18n';

export function AdminFieldSettings({
  isRequired,
  isRequiredFixed,
  onRequiredChange,
}: {
  isRequired: boolean;
  isRequiredFixed: boolean;
  onRequiredChange: (isRequired: boolean) => void;
}) {
  const t = useTranslations('decisions.processBuilder');

  return (
    <>
      <AdminSettingSwitch
        label={t('requiredLabel')}
        checked={isRequired || isRequiredFixed}
        disabled={isRequiredFixed}
        onCheckedChange={onRequiredChange}
      />
      <AdminSettingSwitch
        label={t('confidentialLabel')}
        description={t('confidentialDescription')}
        checked={false}
        disabled
      />
    </>
  );
}

/** A labelled switch with its explanation, read with the switch and shown under the label. */
export function AdminSettingSwitch({
  label,
  description,
  checked,
  disabled,
  onCheckedChange,
}: {
  label: string;
  description?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}) {
  const id = useId();

  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={`${id}-switch`}>{label}</FieldLabel>
        {description ? (
          <FieldDescription id={`${id}-description`}>
            {description}
          </FieldDescription>
        ) : null}
      </FieldContent>
      <Switch
        id={`${id}-switch`}
        className="ms-auto"
        checked={checked}
        disabled={disabled}
        aria-describedby={description ? `${id}-description` : undefined}
        onCheckedChange={onCheckedChange}
      />
    </Field>
  );
}
