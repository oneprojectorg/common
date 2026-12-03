'use client';

import {
  DEFAULT_MONEY_CURRENCY,
  getCurrencySymbol,
  getMoneyFieldCurrency,
} from '@op/common/client';
import { Field, FieldLabel } from '@op/sense/Field';
import { NumberField } from '@op/sense/NumberField';

import { useTranslations } from '@/lib/i18n';

import { CurrencySelect } from './CurrencySelect';
import type { FieldConfigProps } from './fieldRegistry';

/** The currency an amount is asked in, kept as the currency's default, and an optional maximum. */
export function FieldConfigAmount({
  field,
  fieldSchema,
  onUpdateJsonSchema,
}: FieldConfigProps) {
  const t = useTranslations('decisions.processBuilder');
  const properties = fieldSchema.properties ?? {};
  const currency = getMoneyFieldCurrency(fieldSchema) ?? DEFAULT_MONEY_CURRENCY;
  const currencyId = `amount-currency-${field.id}`;

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      <Field className="min-w-0 flex-1">
        <FieldLabel htmlFor={currencyId}>{t('currencyLabel')}</FieldLabel>
        <CurrencySelect
          id={currencyId}
          value={currency}
          onChange={(next) =>
            onUpdateJsonSchema({
              properties: {
                ...properties,
                currency: {
                  ...(typeof properties.currency === 'object' &&
                    properties.currency),
                  type: 'string',
                  default: next,
                },
              },
            })
          }
        />
      </Field>
      <NumberField
        id={`amount-max-${field.id}`}
        label={t('maxAmountLabel')}
        prefixText={getCurrencySymbol(currency)}
        placeholder={t('setMaxAmountLabel')}
        value={field.max ?? null}
        onChange={(max) => onUpdateJsonSchema({ maximum: max ?? undefined })}
        className="min-w-0 flex-1"
      />
    </div>
  );
}
