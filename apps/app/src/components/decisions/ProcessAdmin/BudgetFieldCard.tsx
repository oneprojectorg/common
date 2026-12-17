'use client';

import {
  PROPOSAL_FIELD_DESCRIPTION_MAX_LENGTH,
  getCurrencySymbol,
} from '@op/common/client';
import { Field, FieldLabel } from '@op/sense/Field';
import { NumberField } from '@op/sense/NumberField';
import type { SortableItemControls } from '@op/sense/Sortable';
import { useId } from 'react';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import type { BudgetFieldView } from '../proposalFormSchema';
import { AdminFieldBasics } from './AdminFieldBasics';
import { AdminFieldCard, type FieldDeleteBlock } from './AdminFieldCard';
import { AdminFieldErrors, getErrorAria, pickErrors } from './AdminFieldErrors';
import { AdminFieldSettings } from './AdminFieldSettings';
import { CurrencySelect } from './CurrencySelect';

export function BudgetFieldCard({
  field,
  deleteBlock,
  errors,
  controls,
  isNew,
  onNewComplete,
  onLabelChange,
  onDescriptionChange,
  onRequiredChange,
  onCurrencyChange,
  onMaxChange,
  onRemove,
}: {
  field: BudgetFieldView;
  deleteBlock?: FieldDeleteBlock;
  errors?: readonly TranslationKey[];
  controls: SortableItemControls;
  isNew: boolean;
  onNewComplete: () => void;
  onLabelChange: (label: string) => void;
  onDescriptionChange: (description: string) => void;
  onRequiredChange: (isRequired: boolean) => void;
  onCurrencyChange: (currency: string) => void;
  onMaxChange: (max: number | undefined) => void;
  onRemove: () => void;
}) {
  const t = useTranslations();
  const id = useId();
  const maxErrors = pickErrors(errors, [
    'decisions.processBuilder.budgetMaximumInvalidError',
  ]);

  return (
    <AdminFieldCard
      id={field.id}
      label={field.label.trim() || t('decisions.processAdmin.fieldTypeAmount')}
      isRequired={field.required}
      controls={controls}
      errors={errors}
      isNew={isNew}
      onNewComplete={onNewComplete}
      settings={
        <AdminFieldSettings
          isRequired={field.required}
          isRequiredFixed={false}
          onRequiredChange={onRequiredChange}
        />
      }
      onDelete={onRemove}
      deleteBlocked={deleteBlock}
    >
      <AdminFieldBasics
        field={field}
        errors={errors}
        descriptionMaxLength={PROPOSAL_FIELD_DESCRIPTION_MAX_LENGTH}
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
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <NumberField
            id={`${id}-max`}
            label={t('decisions.processBuilder.maxAmountLabel')}
            prefixText={getCurrencySymbol(field.currency)}
            placeholder={t('decisions.processBuilder.setMaxAmountLabel')}
            value={field.max ?? null}
            onChange={(max) => onMaxChange(max ?? undefined)}
            {...getErrorAria(`${id}-max-shown-error`, maxErrors)}
          />
          <AdminFieldErrors id={`${id}-max-shown-error`} errors={maxErrors} />
        </div>
      </div>
      <p className="text-muted-foreground">
        {t('decisions.processBuilder.budgetFieldDescription')}
      </p>
    </AdminFieldCard>
  );
}
