'use client';

import { getCurrencySymbol } from '@op/common/client';
import { Field, FieldLabel } from '@op/sense/Field';
import { NumberField } from '@op/sense/NumberField';
import type { SortableItemControls } from '@op/sense/Sortable';
import { useId } from 'react';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import type { BudgetFieldView } from '../proposalTemplate';
import { AdminFieldBasics } from './AdminFieldBasics';
import { AdminFieldCard } from './AdminFieldCard';
import { AdminFieldSettings } from './AdminFieldSettings';
import { CurrencySelect } from './CurrencySelect';

export function BudgetFieldCard({
  field,
  votingPhaseName,
  errors = [],
  controls,
  isNew,
  onNewComplete,
  onBlur,
  onLabelChange,
  onDescriptionChange,
  onRequiredChange,
  onCurrencyChange,
  onMaxChange,
  onRemove,
}: {
  field: BudgetFieldView;
  votingPhaseName?: string;
  errors?: TranslationKey[];
  controls: SortableItemControls;
  isNew: boolean;
  onNewComplete: () => void;
  onBlur: () => void;
  onLabelChange: (label: string) => void;
  onDescriptionChange: (description: string) => void;
  onRequiredChange: (isRequired: boolean) => void;
  onCurrencyChange: (currency: string) => void;
  onMaxChange: (max: number | undefined) => void;
  onRemove: () => void;
}) {
  const t = useTranslations();
  const id = useId();

  return (
    <AdminFieldCard
      id={field.id}
      label={field.label.trim() || t('decisions.budgetLabel')}
      isRequired={field.required}
      controls={controls}
      errors={errors}
      isNew={isNew}
      onNewComplete={onNewComplete}
      onBlur={onBlur}
      settings={
        <AdminFieldSettings
          isRequired={field.required}
          isRequiredFixed={false}
          onRequiredChange={onRequiredChange}
        />
      }
      onDelete={onRemove}
      deleteBlocked={
        votingPhaseName
          ? {
              title: t('decisions.processAdmin.budgetFieldInUseTitle'),
              description: t.rich('decisions.processAdmin.budgetFieldInUse', {
                phase: votingPhaseName,
                strong: (chunks) => (
                  <strong>
                    <bdi>{chunks}</bdi>
                  </strong>
                ),
              }),
            }
          : undefined
      }
    >
      <AdminFieldBasics
        field={field}
        onLabelChange={onLabelChange}
        onDescriptionChange={onDescriptionChange}
      />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <Field className="min-w-0 flex-1">
          <FieldLabel htmlFor={`${id}-currency`}>
            {t('decisions.processBuilder.currencyLabel')}
          </FieldLabel>
          <CurrencySelect
            id={`${id}-currency`}
            value={field.currency}
            onChange={onCurrencyChange}
          />
        </Field>
        <NumberField
          id={`${id}-max`}
          label={t('decisions.processBuilder.maxAmountLabel')}
          prefixText={getCurrencySymbol(field.currency)}
          placeholder={t('decisions.processBuilder.setMaxAmountLabel')}
          value={field.max ?? null}
          onChange={(max) => onMaxChange(max ?? undefined)}
          className="min-w-0 flex-1"
        />
      </div>
      <p className="text-muted-foreground">
        {t('decisions.processBuilder.budgetFieldDescription')}
      </p>
    </AdminFieldCard>
  );
}
