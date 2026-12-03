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

import {
  type ProposalExportFieldsChoice,
  getChosenProposalExportFieldKeys,
} from './proposalExportFields';
import { useListedProposalExportFields } from './useListedProposalExportFields';

interface ExportProposalDetailsFieldSuspenseProps {
  processInstanceId: string;
  /** The phase whose template lists the fields. Omit for the current phase. */
  phaseId?: string;
  value: ProposalExportFieldsChoice;
  onValueChange: (value: ProposalExportFieldsChoice) => void;
  /** Counted while the value is `chosen`. */
  chosenKeys: ReadonlySet<string>;
  /** Translated line under the select that says whose fields these are. */
  hint: string;
  disabled: boolean;
}

export const ExportProposalDetailsFieldSuspense = ({
  processInstanceId,
  phaseId,
  value,
  onValueChange,
  chosenKeys,
  hint,
  disabled,
}: ExportProposalDetailsFieldSuspenseProps) => {
  const t = useTranslations();
  const fields = useListedProposalExportFields({ processInstanceId, phaseId });
  const id = useId();
  const triggerId = `${id}-details`;
  const hintId = `${id}-details-hint`;
  const items: { value: ProposalExportFieldsChoice; label: string }[] = [
    {
      value: 'all',
      label: t('decisions.proposals.exportAllFieldsOption', {
        count: fields.length,
      }),
    },
    {
      value: 'chosen',
      label:
        value === 'chosen'
          ? t('decisions.proposals.exportChosenFieldsOption', {
              count: getChosenProposalExportFieldKeys({
                fields,
                chosenKeys,
              }).length,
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
