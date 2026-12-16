import { db, sql } from '@op/db/client';
import { proposals } from '@op/db/schema';
import { logger } from '@op/logging';
import { type SQL, count as countFn } from 'drizzle-orm';

import {
  DEFAULT_MONEY_CURRENCY,
  type MoneyAmount,
  isValidCurrencyCode,
} from '../../money';

export async function getListTotals({
  where,
  processInstanceId,
  includeBudgetTotal,
}: {
  where: SQL;
  processInstanceId: string;
  includeBudgetTotal: boolean;
}): Promise<{ total: number; budgetTotal: MoneyAmount | null }> {
  if (!includeBudgetTotal) {
    const [row] = await db
      .select({ count: countFn() })
      .from(proposals)
      .where(where);
    return { total: Number(row?.count ?? 0), budgetTotal: null };
  }

  const { amount, currency } = getStoredBudgetColumns();
  const [row] = await db
    .select({
      count: countFn(),
      amount: sql<string | null>`sum(${amount})`,
      minCurrency: sql<string | null>`min(${currency})`,
      maxCurrency: sql<string | null>`max(${currency})`,
    })
    .from(proposals)
    .where(where);

  const total = Number(row?.count ?? 0);
  if (!row || row.amount == null || row.minCurrency == null) {
    return { total, budgetTotal: null };
  }
  if (row.minCurrency !== row.maxCurrency) {
    logger.warn('Proposal budgets cannot be summed', {
      processInstanceId,
      reason: 'mixed-currencies',
    });
    return { total, budgetTotal: null };
  }
  if (!isValidCurrencyCode(row.minCurrency)) {
    logger.warn('Proposal budgets cannot be summed', {
      processInstanceId,
      reason: 'invalid-currency',
    });
    return { total, budgetTotal: null };
  }
  return {
    total,
    budgetTotal: { amount: Number(row.amount), currency: row.minCurrency },
  };
}

// Casts run only after `jsonb_typeof` or the pattern accepts the value, so stored data cannot fail the list.
function getStoredBudgetColumns(): { amount: SQL; currency: SQL } {
  const budget = sql`${proposals.proposalData}->'budget'`;
  const isCanonical = sql`jsonb_typeof(${budget}->'amount') = 'number' AND jsonb_typeof(${budget}->'currency') = 'string'`;
  const isLegacy = sql`(jsonb_typeof(${budget}) = 'number' OR (jsonb_typeof(${budget}) = 'string' AND btrim(${budget} #>> '{}') ~ '^-?[0-9]+([.][0-9]+)?$'))`;

  return {
    amount: sql`CASE WHEN ${isCanonical} THEN (${budget}->>'amount')::numeric WHEN ${isLegacy} THEN btrim(${budget} #>> '{}')::numeric END`,
    currency: sql`CASE WHEN ${isCanonical} THEN upper(btrim(${budget}->>'currency')) WHEN ${isLegacy} THEN ${DEFAULT_MONEY_CURRENCY}::text END`,
  };
}
