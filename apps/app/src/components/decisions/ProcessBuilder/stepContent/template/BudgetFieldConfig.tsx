'use client';

import { ProposalTemplateSchema } from '@op/common';
import { DEFAULT_MONEY_CURRENCY, getCurrencySymbol } from '@op/common/client';
import { CollapsibleConfigCard } from '@op/sense/CollapsibleConfigCard';
import { Field, FieldLabel } from '@op/sense/Field';
import { NumberField } from '@op/sense/NumberField';
import { Switch } from '@op/sense/Switch';
import { useCallback, useId } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  getFieldSchema,
  isFieldRequired,
  setFieldRequired,
} from '../../../proposalTemplate';
import { CurrencySelect } from './CurrencySelect';

export function BudgetFieldConfig({
  template,
  onTemplateChange,
}: {
  template: ProposalTemplateSchema;
  onTemplateChange: React.Dispatch<
    React.SetStateAction<ProposalTemplateSchema>
  >;
}) {
  const t = useTranslations('decisions');
  const showInTemplateId = useId();
  const requiredId = useId();

  const budgetSchema = getFieldSchema(template, 'budget');
  const showBudget = !!budgetSchema;
  const budgetCurrency =
    (budgetSchema?.properties?.currency as { default?: string } | undefined)
      ?.default ?? DEFAULT_MONEY_CURRENCY;
  const budgetCurrencySymbol = getCurrencySymbol(budgetCurrency);
  const budgetMaxAmount = budgetSchema?.maximum as number | undefined;
  const budgetRequired = isFieldRequired(template, 'budget');

  const badgeLabel = showBudget
    ? budgetRequired
      ? t('processBuilder.requiredLabel')
      : t('processBuilder.optionalLabel')
    : undefined;

  const handleShowBudgetChange = useCallback(
    (show: boolean) => {
      if (show) {
        onTemplateChange((prev) => ({
          ...prev,
          properties: {
            ...prev.properties,
            budget: {
              type: 'object',
              title: t('budgetLabel'),
              'x-format': 'money',
              properties: {
                amount: { type: 'number' },
                currency: { type: 'string', default: DEFAULT_MONEY_CURRENCY },
              },
            },
          },
        }));
      } else {
        onTemplateChange((prev) => {
          const { budget: _, ...restProps } = prev.properties ?? {};
          const required = (prev.required ?? []).filter(
            (id) => id !== 'budget',
          );
          return {
            ...prev,
            properties: restProps,
            required: required.length > 0 ? required : undefined,
          };
        });
      }
    },
    [onTemplateChange, t],
  );

  const handleBudgetCurrencyChange = useCallback(
    (currency: string) => {
      onTemplateChange((prev) => {
        const existing = getFieldSchema(prev, 'budget');
        if (!existing) {
          return prev;
        }
        const existingProps = (existing.properties ?? {}) as Record<
          string,
          Record<string, unknown>
        >;
        return {
          ...prev,
          properties: {
            ...prev.properties,
            budget: {
              ...existing,
              properties: {
                ...existingProps,
                currency: {
                  ...(existingProps.currency ?? { type: 'string' }),
                  default: currency,
                },
              },
            },
          },
        };
      });
    },
    [onTemplateChange],
  );

  const handleBudgetMaxChange = useCallback(
    (value: number | null) => {
      onTemplateChange((prev) => {
        const existing = getFieldSchema(prev, 'budget');
        if (!existing) {
          return prev;
        }
        const updated = { ...existing };
        if (value != null) {
          updated.maximum = value;
        } else {
          delete updated.maximum;
        }
        return {
          ...prev,
          properties: { ...prev.properties, budget: updated },
        };
      });
    },
    [onTemplateChange],
  );

  const handleBudgetRequiredChange = useCallback(
    (required: boolean) => {
      onTemplateChange((prev) => setFieldRequired(prev, 'budget', required));
    },
    [onTemplateChange],
  );

  return (
    <CollapsibleConfigCard
      label={t('proposals.fundingAmountLabel')}
      badgeLabel={badgeLabel}
      isCollapsible
      locked
    >
      <div className="space-y-4">
        {showBudget && (
          <>
            <Field>
              <FieldLabel htmlFor="budget-currency">
                {t('processBuilder.currencyLabel')}
              </FieldLabel>
              <CurrencySelect
                id="budget-currency"
                value={budgetCurrency}
                onChange={handleBudgetCurrencyChange}
              />
            </Field>
            <NumberField
              id="budget-max"
              label={t('processBuilder.maxAmountLabel')}
              prefixText={budgetCurrencySymbol}
              placeholder={t('processBuilder.setMaxAmountLabel')}
              value={budgetMaxAmount ?? null}
              onChange={handleBudgetMaxChange}
            />
          </>
        )}
        {/* Required? (left) and Show in template? (right) share one row. */}
        <div className="flex items-center justify-between gap-4 pt-2">
          {showBudget ? (
            <Field orientation="horizontal" className="w-auto">
              <FieldLabel htmlFor={requiredId}>
                {t('processBuilder.criterionRequiredQuestion')}
              </FieldLabel>
              <Switch
                id={requiredId}
                checked={budgetRequired}
                onCheckedChange={handleBudgetRequiredChange}
                aria-label={t('processBuilder.criterionRequiredQuestion')}
              />
            </Field>
          ) : (
            <span />
          )}
          <Field orientation="horizontal" className="w-auto">
            <FieldLabel htmlFor={showInTemplateId}>
              {t('processBuilder.showInTemplateLabel')}
            </FieldLabel>
            <Switch
              id={showInTemplateId}
              checked={showBudget}
              onCheckedChange={handleShowBudgetChange}
              aria-label={t('processBuilder.showInTemplateLabel')}
              data-testid="budget-show-in-template-toggle"
            />
          </Field>
        </div>
      </div>
    </CollapsibleConfigCard>
  );
}
