'use client';

import { Checkbox } from '@op/sense/Checkbox';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@op/sense/Field';
import type { ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

interface ExportIncludeOptionProps {
  /** The checkbox id. The label gets `${id}-label`, for a nested group to point at. */
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled: boolean;
}

/** The "Include" field of an export: one `ExportIncludeOption` per extra the file can carry. */
export const ExportIncludeField = ({ children }: { children: ReactNode }) => {
  const t = useTranslations();

  return (
    // `gap-1` under the legend's own margin: a checkbox group sits 4px lower
    // than a single control.
    <FieldSet className="gap-1">
      <FieldLegend variant="label" className="text-sm">
        {t('decisions.proposals.exportIncludeLabel')}
      </FieldLegend>
      <FieldGroup className="gap-3">{children}</FieldGroup>
    </FieldSet>
  );
};

export const ExportIncludeOption = ({
  id,
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
}: ExportIncludeOptionProps) => (
  <Field orientation="horizontal" data-disabled={disabled}>
    <Checkbox
      id={id}
      checked={checked}
      disabled={disabled}
      aria-describedby={`${id}-description`}
      onCheckedChange={onCheckedChange}
    />
    <FieldContent className="gap-0">
      <FieldLabel id={`${id}-label`} htmlFor={id} className="font-normal">
        {label}
      </FieldLabel>
      <FieldDescription id={`${id}-description`}>
        {description}
      </FieldDescription>
    </FieldContent>
  </Field>
);
