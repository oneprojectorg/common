'use client';

import { Field, FieldDescription, FieldLabel } from '@op/sense/Field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@op/sense/Select';
import { useId } from 'react';

import { useTranslations } from '@/lib/i18n';

import type { ProposalExportFieldsChoice } from './proposalExportFields';

interface ExportProposalDetailsFieldProps {
  value: ProposalExportFieldsChoice;
  onValueChange: (value: ProposalExportFieldsChoice) => void;
  /** Fields in the list. */
  fieldCount: number;
  /** Fields checked in the list, shown while the value is `chosen`. */
  chosenCount: number;
  /** Translated line under the select that says whose fields these are. */
  hint: string;
  disabled: boolean;
}

/** Whether an export writes every listed proposal field or only the chosen ones. */
export const ExportProposalDetailsField = ({
  value,
  onValueChange,
  fieldCount,
  chosenCount,
  hint,
  disabled,
}: ExportProposalDetailsFieldProps) => {
  const t = useTranslations();
  const id = useId();
  const triggerId = `${id}-details`;
  const hintId = `${id}-details-hint`;
  const items: { value: ProposalExportFieldsChoice; label: string }[] = [
    {
      value: 'all',
      label: t('decisions.proposals.exportAllFieldsOption', {
        count: fieldCount,
      }),
    },
    {
      value: 'chosen',
      label:
        value === 'chosen'
          ? t('decisions.proposals.exportChosenFieldsOption', {
              count: chosenCount,
            })
          : t('decisions.proposals.exportChooseFieldsOption'),
    },
  ];

  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={triggerId} className="text-sm">
        {t('decisions.proposals.exportFieldsLabel')}
      </FieldLabel>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next === 'all' || next === 'chosen') {
            onValueChange(next);
          }
        }}
        disabled={disabled}
      >
        <SelectTrigger
          id={triggerId}
          aria-describedby={hintId}
          className="w-full"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription id={hintId}>{hint}</FieldDescription>
    </Field>
  );
};
