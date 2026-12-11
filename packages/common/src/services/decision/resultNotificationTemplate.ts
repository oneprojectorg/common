import { z } from 'zod';

import { DEFAULT_MONEY_CURRENCY, isValidCurrencyCode } from '../../money';
import { renderMessageTemplate } from '../../utils/messageTemplate';
import type { BudgetData } from './proposalDataSchema';

// `amount` resolves to the awarded amount for a selected proposal, and to ''
// for one that was not selected or was published without an amount.
export const RESULT_NOTIFICATION_TOKENS = [
  'name',
  'proposal',
  'amount',
  'phase',
] as const;

export type ResultNotificationToken =
  (typeof RESULT_NOTIFICATION_TOKENS)[number];

export const resultNotificationToken = (token: ResultNotificationToken) =>
  `{{${token}}}`;

export const RESULT_NOTIFICATION_MESSAGE_MAX_LENGTH = 4000;

const resultNotificationMessageSchema = z
  .string()
  .trim()
  .min(1)
  .max(RESULT_NOTIFICATION_MESSAGE_MAX_LENGTH);

export const resultNotificationMessagesSchema = z.object({
  selected: resultNotificationMessageSchema,
  notSelected: resultNotificationMessageSchema,
});

export type ResultNotificationMessages = z.infer<
  typeof resultNotificationMessagesSchema
>;

export type ResultNotificationOutcome = 'selected' | 'notSelected';

export type ResultNotificationValues = {
  name: string;
  proposal: string;
  amount: string;
  phase: string;
};

/** Anything else in double braces is left exactly as typed. */
export function renderResultNotificationMessage({
  template,
  values,
}: {
  template: string;
  values: ResultNotificationValues;
}): string {
  return renderMessageTemplate({
    template,
    tokens: RESULT_NOTIFICATION_TOKENS,
    values,
  });
}

export function selectResultNotificationTemplate({
  messages,
  outcome,
}: {
  messages: ResultNotificationMessages;
  outcome: ResultNotificationOutcome;
}): string {
  return outcome === 'selected' ? messages.selected : messages.notSelected;
}

/**
 * Never falls back to the requested budget: that would tell a selected author
 * they were awarded exactly what they asked for, in an email we can't take
 * back. The currency is the one the award was entered in: the proposal's
 * budget's, else the process's.
 */
export function resolveResultAmount({
  allocated,
  budget,
  processCurrency,
}: {
  allocated: string | null;
  budget: BudgetData | undefined;
  processCurrency: string;
}): { amount: number | null; currency: string } {
  const amount = allocated === null ? null : Number(allocated);
  const currency = isValidCurrencyCode(budget?.currency)
    ? budget.currency
    : processCurrency;

  return {
    amount: amount !== null && Number.isFinite(amount) ? amount : null,
    currency: isValidCurrencyCode(currency) ? currency : DEFAULT_MONEY_CURRENCY,
  };
}

export function formatResultAmount(input: {
  allocated: string | null;
  budget: BudgetData | undefined;
  processCurrency: string;
}): string {
  const { amount, currency } = resolveResultAmount(input);

  if (amount === null) {
    return '';
  }

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
  }).format(amount);
}
