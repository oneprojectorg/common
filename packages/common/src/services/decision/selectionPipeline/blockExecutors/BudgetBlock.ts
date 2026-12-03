import type { Proposal } from '@op/db/schema';
import type { AmountUnit } from '@op/types/amountUnit';

import { ValidationError } from '../../../../utils';
import {
  getUnitLabel,
  isAtMost,
  isSameUnit,
  sumAmounts,
} from '../../fieldUnit';
import { evaluateExpression, setValueByPath } from '../expressionEvaluator';
import type {
  BlockExecutionResult,
  BlockExecutor,
  BudgetBlock as BudgetBlockType,
  ExecutionContext,
} from '../types';

/** The amount the block spends; null when it is not a non-negative number. */
export function getBudgetAmount({
  block,
  context,
}: {
  block: BudgetBlockType;
  context: Pick<ExecutionContext, 'variables' | 'outputs'>;
}): number | null {
  const budget =
    typeof block.budget === 'number'
      ? block.budget
      : evaluateExpression(block.budget, { ...context, record: context });

  return typeof budget === 'number' && Number.isFinite(budget) && budget >= 0
    ? budget
    : null;
}

export class BudgetBlock implements BlockExecutor<BudgetBlockType> {
  execute(
    block: BudgetBlockType,
    context: ExecutionContext,
  ): BlockExecutionResult {
    const budget = getBudgetAmount({ block, context });

    if (budget === null) {
      throw new ValidationError(
        'The selection needs a non-negative budget. Set the budget in the phase settings.',
      );
    }

    const { proposalCosts } = context;

    if (!proposalCosts) {
      throw new ValidationError(
        'The selection needs proposal costs, but this phase prices no proposal field.',
      );
    }

    const accepted: Proposal[] = [];
    const walkedProposals: Proposal[] = [];
    let acceptedTotal = 0;
    let walkUnit: AmountUnit | undefined;

    for (const [index, proposal] of context.proposals.entries()) {
      const priced = proposalCosts.get(proposal.id);
      // Only a proposal the walk reaches can block the selection.
      if (priced instanceof Error) {
        throw priced;
      }
      // Unpriced costs nothing, as on a ballot, whatever its unit.
      const cost = priced?.amount ?? 0;
      if (priced && priced.amount !== null) {
        walkUnit ??= priced.unit;
        // One budget cannot count unlike units; only the walked proposals matter.
        if (!isSameUnit(priced.unit, walkUnit)) {
          throw new ValidationError(
            `Selection is misconfigured: the proposals price their cost in different units (${getUnitLabel(walkUnit)}, ${getUnitLabel(priced.unit)}), so one budget cannot count them together.`,
          );
        }
      }
      const walked: Proposal = structuredClone(proposal);
      setValueByPath(walked, 'metadata.position', index + 1);
      setValueByPath(walked, 'metadata.cost', cost);
      setValueByPath(
        walked,
        'metadata.budgetAvailable',
        sumAmounts([budget, -acceptedTotal]),
      );
      walkedProposals.push(walked);

      const total = sumAmounts([acceptedTotal, cost]);
      if (!isAtMost({ amount: total, limit: budget })) {
        continue;
      }
      accepted.push(walked);
      acceptedTotal = total;
    }

    // The budget and every cost share the walk's unit, so the count can show
    // them in it rather than in the process currency.
    if (walkUnit) {
      for (const walked of walkedProposals) {
        setValueByPath(walked, 'metadata.unit', walkUnit);
      }
    }

    return { proposals: accepted, walked: walkedProposals };
  }
}
