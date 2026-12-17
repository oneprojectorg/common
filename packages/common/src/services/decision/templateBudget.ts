import { DEFAULT_MONEY_CURRENCY } from '../../money';
import { resolveMoneyFieldCurrency } from './rubric/money';
import type { FormJsonSchema } from './types';

/**
 * Whether a proposal template collects a budget — i.e. has a `budget` key in
 * its `properties`. The process builder deletes the key entirely when the
 * budget toggle is switched off, so presence is the source of truth.
 */
export function templateCollectsBudget(
  formSchema: FormJsonSchema | null | undefined,
): boolean {
  return Boolean(formSchema?.properties && 'budget' in formSchema.properties);
}

/**
 * The currency a process is budgeted in: the one its proposal template's
 * budget field pins, else the default.
 */
export function getTemplateBudgetCurrency(
  formSchema: FormJsonSchema | null | undefined,
): string {
  const budget = formSchema?.properties?.budget;
  return budget ? resolveMoneyFieldCurrency(budget) : DEFAULT_MONEY_CURRENCY;
}

export interface ProcessBudgetPhase {
  phaseId: string;
  settings?: Record<string, unknown> | null;
}

export function getProcessBudget({
  phases,
  currentPhaseId,
}: {
  phases: readonly ProcessBudgetPhase[] | null | undefined;
  currentPhaseId: string | null | undefined;
}): number | undefined {
  const budgets = (phases ?? []).map((phase) => ({
    phaseId: phase.phaseId,
    budget: readBudget(phase.settings),
  }));
  const current = budgets.find(
    ({ phaseId, budget }) => phaseId === currentPhaseId && budget !== undefined,
  );

  return (current ?? budgets.find(({ budget }) => budget !== undefined))
    ?.budget;
}

const readBudget = (
  settings: Record<string, unknown> | null | undefined,
): number | undefined => {
  const value = settings?.budget;
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined;
};
