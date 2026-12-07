'use client';

import { Field, FieldContent, FieldLabel } from '@op/sense/Field';
import { Switch } from '@op/sense/Switch';
import { useId } from 'react';

import { useTranslations } from '@/lib/i18n';

export function AdminFieldSettings({
  isRequired,
  onRequiredChange,
}: {
  isRequired: boolean;
  onRequiredChange: (isRequired: boolean) => void;
}) {
  const t = useTranslations('decisions.processBuilder');

  return (
    <AdminSettingSwitch
      label={t('requiredLabel')}
      checked={isRequired}
      onCheckedChange={onRequiredChange}
    />
  );
}

function AdminSettingSwitch({
  label,
  checked,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();

  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={`${id}-switch`}>{label}</FieldLabel>
      </FieldContent>
      <Switch
        id={`${id}-switch`}
        className="ms-auto"
        checked={checked}
        onCheckedChange={onCheckedChange}
      />
    </Field>
  );
}
