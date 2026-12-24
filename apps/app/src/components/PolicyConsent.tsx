'use client';

import { Checkbox } from '@op/sense/Checkbox';
import { Field, FieldLabel } from '@op/sense/Field';
import { type ReactNode, useId } from 'react';

import { useTranslations } from '@/lib/i18n';

/**
 * "I agree to the Terms of Service and Privacy Policy", as a checkbox. The
 * caller keeps the answer; the policies open in a new tab.
 */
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

/**
 * A link to a policy page from inside a consent label. Opens in a new tab,
 * said out loud for screen readers, without toggling the checkbox the label
 * belongs to: the click must not reach the surrounding control.
 */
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
