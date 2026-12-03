'use client';

import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from '@op/sense/Field';
import { Switch } from '@op/sense/Switch';
import { type ReactNode, type Ref, useId } from 'react';

import { useTranslations } from '@/lib/i18n';

/** What the Settings popover holds for every field; a type's own settings follow as children. */
export function AdminFieldSettings({
  isRequired,
  isRequiredFixed,
  onRequiredChange,
  children,
}: {
  isRequired: boolean;
  /** A location is always required. */
  isRequiredFixed: boolean;
  onRequiredChange: (isRequired: boolean) => void;
  children?: ReactNode;
}) {
  const t = useTranslations('decisions.processBuilder');
  const id = useId();

  return (
    <>
      <Field orientation="horizontal">
        <FieldLabel htmlFor={`${id}-required`}>{t('requiredLabel')}</FieldLabel>
        <Switch
          id={`${id}-required`}
          className="ms-auto"
          checked={isRequired}
          disabled={isRequiredFixed}
          onCheckedChange={onRequiredChange}
        />
      </Field>
      <AdminSettingSwitch
        label={t('confidentialLabel')}
        description={t('confidentialDescription')}
        checked={false}
        disabled
      />
      {children}
    </>
  );
}

/** A labelled switch with its explanation, read with the switch and shown under the label. */
export function AdminSettingSwitch({
  label,
  description,
  checked,
  disabled,
  switchRef,
  onCheckedChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  switchRef?: Ref<HTMLElement>;
  onCheckedChange?: (checked: boolean) => void;
}) {
  const id = useId();

  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={`${id}-switch`}>{label}</FieldLabel>
        <FieldDescription id={`${id}-description`}>
          {description}
        </FieldDescription>
      </FieldContent>
      <Switch
        ref={switchRef}
        id={`${id}-switch`}
        className="ms-auto"
        checked={checked}
        disabled={disabled}
        aria-describedby={`${id}-description`}
        onCheckedChange={onCheckedChange}
      />
    </Field>
  );
}
