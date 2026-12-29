'use client';

import { Checkbox } from '@op/sense/Checkbox';
import { Field, FieldLabel } from '@op/sense/Field';
import { type ReactNode, useId } from 'react';

import { useTranslations } from '@/lib/i18n';

export const PolicyConsentField = ({
  checked,
  onCheckedChange,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) => {
  const t = useTranslations();
  const id = useId();

  return (
    <Field orientation="horizontal">
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
      <FieldLabel htmlFor={id}>
        <span className="text-sm">
          {t.rich('auth.policyConsentShort', {
            tos: (chunks: ReactNode) => (
              <PolicyLink href="/info/tos">{chunks}</PolicyLink>
            ),
            privacy: (chunks: ReactNode) => (
              <PolicyLink href="/info/privacy">{chunks}</PolicyLink>
            ),
          })}
        </span>
      </FieldLabel>
    </Field>
  );
};

// Inside the checkbox's label: a click must not toggle the checkbox.
const PolicyLink = ({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) => {
  const t = useTranslations();

  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-primary underline"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
      <span className="sr-only"> {t('shell.newTabHint')}</span>
    </a>
  );
};
