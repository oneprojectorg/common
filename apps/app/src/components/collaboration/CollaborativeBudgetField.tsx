'use client';

import { useCollaborativeFragment } from '@/hooks/useCollaborativeFragment';
import { formatNumber } from '@/utils/formatting';
import type { BudgetData } from '@op/common/client';
import { DEFAULT_MONEY_CURRENCY, getCurrencySymbol } from '@op/common/client';
import { NumberField } from '@op/sense/NumberField';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef } from 'react';

import { useTranslations } from '@/lib/i18n';

import { useCollaborativeDoc } from './CollaborativeDocContext';

interface CollaborativeBudgetFieldProps {
  /** Visible field label. Falls back to "Funding amount". */
  title?: string;
  description?: ReactNode;
  required?: boolean;
  minAmount?: number;
  maxAmount?: number;
  initialValue?: BudgetData | null;
  onChange?: (budget: BudgetData | null) => void;
  /** The template's currency; shown and stamped on every amount entered. */
  currency?: string;
  fragmentName?: string;
}

/**
 * Collaborative budget input synced via Yjs XmlFragment.
 * Stores `MoneyAmount` (`{ amount, currency }`) as a JSON string in the shared doc
 * for future multi-currency support.
 *
 * Rendered as a permanently-visible labelled number input with a currency-symbol
 * addon. The input is half the form column's width (Figma: 272 of 544).
 */
export function CollaborativeBudgetField({
  title,
  description,
  required = false,
  minAmount,
  maxAmount,
  initialValue = null,
  onChange,
  currency = DEFAULT_MONEY_CURRENCY,
  fragmentName = 'budget',
}: CollaborativeBudgetFieldProps) {
  const t = useTranslations();
  const { ydoc } = useCollaborativeDoc();

  const initialBudgetValue =
    initialValue !== null
      ? { currency: initialValue.currency, amount: initialValue.amount }
      : null;

  const [budgetText, setBudgetText] = useCollaborativeFragment(
    ydoc,
    fragmentName,
    initialBudgetValue ? JSON.stringify(initialBudgetValue) : '',
  );

  const budget = budgetText ? (JSON.parse(budgetText) as BudgetData) : null;
  const setBudget = (newBudget: BudgetData | null) =>
    setBudgetText(newBudget ? JSON.stringify(newBudget) : '');

  const onChangeRef = useRef(onChange);
  const lastEmittedRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const budgetAmount = budget?.amount ?? null;
  const currencySymbol = useMemo(() => getCurrencySymbol(currency), [currency]);

  const placeholderText = maxAmount
    ? t('editor.budgetMaxHint', { amount: formatNumber(maxAmount) })
    : t('editor.budgetPlaceholder');

  const handleChange = (value: number | null) => {
    if (value === null) {
      setBudget(null);
    } else {
      setBudget({
        currency,
        amount: value,
      });
    }
  };

  useEffect(() => {
    const emitted = budgetText ? (JSON.parse(budgetText) as BudgetData) : null;
    const key = emitted ? `${emitted.amount}:${emitted.currency}` : null;

    if (lastEmittedRef.current === key) {
      return;
    }

    lastEmittedRef.current = key ?? undefined;
    onChangeRef.current?.(emitted);
  }, [budgetText]);

  return (
    <NumberField
      label={title ?? t('decisions.proposals.fundingAmountLabel')}
      description={description}
      required={required}
      aria-required={required || undefined}
      value={budgetAmount}
      onChange={handleChange}
      minValue={minAmount ?? 0}
      maxValue={maxAmount}
      prefixText={currencySymbol}
      placeholder={placeholderText}
      className="w-full gap-2"
      inputGroupClassName="sm:max-w-68"
    />
  );
}
