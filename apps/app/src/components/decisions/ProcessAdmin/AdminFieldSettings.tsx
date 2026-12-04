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

/** What the Settings popover holds for every field. */
export function AdminFieldSettings({
  isRequired,
  isRequiredFixed,
  onRequiredChange,
}: {
  isRequired: boolean;
  /** A location is always required. */
  isRequiredFixed: boolean;
  onRequiredChange: (isRequired: boolean) => void;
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
    </>
  );
}

/** A labelled switch with its explanation, read with the switch and shown under the label. */
export function AdminSettingSwitch({
  label,
  switchLabel,
  description,
  checked,
  disabled,
  switchRef,
  onCheckedChange,
}: {
  label: string;
  /** Names the switch where several share a visible label; it starts with that label. */
  switchLabel?: string;
  description: ReactNode;
  checked: boolean;
  disabled?: boolean;
  switchRef?: Ref<HTMLElement>;
  onCheckedChange?: (checked: boolean) => void;
}) {
  const id = useId();

  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={`${id}-switch`}>
          {switchLabel ? (
            <>
              <span aria-hidden>{label}</span>
              <span className="sr-only">{switchLabel}</span>
            </>
          ) : (
            label
          )}
        </FieldLabel>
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
