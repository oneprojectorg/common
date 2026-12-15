import type { Proposal } from '@op/db/schema';

import {
  evaluateExpression,
  proposalExpressionContext,
  setValueByPath,
} from '../expressionEvaluator';
import type {
  BlockExecutionResult,
  BlockExecutor,
  ExecutionContext,
  Expression,
  ExpressionContext,
  ScoreBlock as ScoreBlockType,
  ScoringCriteria,
} from '../types';

type NormalizeValue = (
  value: number,
  field: string | Expression | undefined,
) => number;

export class ScoreBlock implements BlockExecutor<ScoreBlockType> {
  execute(
    block: ScoreBlockType,
    context: ExecutionContext,
  ): BlockExecutionResult {
    const scoredProposals = context.proposals.map((proposal) => {
      const score = evaluateScoreFormula({
        formula: block.formula,
        recordContext: proposalExpressionContext(context, proposal),
        normalizeValue: (value, field) =>
          this.normalizeValue(value, field, context),
      });

      // Create a deep copy and set the score
      // structuredClone is available in Node 17+ and modern browsers
      const scoredProposal: Proposal = structuredClone(proposal);
      setValueByPath(scoredProposal, block.scoreField, score);

      return scoredProposal;
    });

    return {
      proposals: scoredProposals,
    };
  }

  private normalizeValue(
    value: number,
    field: string | Expression | undefined,
    context: ExecutionContext,
  ): number {
    if (!field) {
      return value;
    }

    // Get all values for this field
    const fieldExpr = typeof field === 'string' ? { field: field } : field;
    const values = context.proposals
      .map((p) => {
        const result = evaluateExpression(
          fieldExpr,
          proposalExpressionContext(context, p),
        );
        return typeof result === 'number' ? result : 0;
      })
      .filter((v) => typeof v === 'number');

    if (values.length === 0) {
      return 0;
    }

    const min = Math.min(...values);
    const max = Math.max(...values);

    // Avoid division by zero
    if (max === min) {
      return 0.5;
    }

    // Normalize to 0-1
    return (value - min) / (max - min);
  }
}

/**
 * The score a formula gives one record. `normalizeValue` scales a criterion
 * that sets `normalize` against the other records.
 */
export function evaluateScoreFormula({
  formula,
  recordContext,
  normalizeValue,
}: {
  formula: ScoreBlockType['formula'];
  recordContext: ExpressionContext;
  normalizeValue: NormalizeValue;
}): number {
  if (Array.isArray(formula)) {
    return calculateCompositeScore({
      criteria: formula,
      recordContext,
      normalizeValue,
    });
  }

  const result = evaluateExpression(formula, recordContext);
  return typeof result === 'number' ? result : 0;
}

function calculateCompositeScore({
  criteria,
  recordContext,
  normalizeValue,
}: {
  criteria: ScoringCriteria[];
  recordContext: ExpressionContext;
  normalizeValue: NormalizeValue;
}): number {
  let totalScore = 0;

  for (const criterion of criteria) {
    let value: number;

    // Get the raw value
    if (criterion.field) {
      const fieldExpr =
        typeof criterion.field === 'string'
          ? { field: criterion.field }
          : criterion.field;
      const result = evaluateExpression(fieldExpr, recordContext);
      value = typeof result === 'number' ? result : 0;
    } else if (criterion.expression) {
      const result = evaluateExpression(criterion.expression, recordContext);
      value = typeof result === 'number' ? result : 0;
    } else {
      continue;
    }

    // Normalize if requested
    if (criterion.normalize) {
      value = normalizeValue(value, criterion.field);
    }

    // Invert if requested
    if (criterion.invert) {
      value = 1 - value;
    }

    // Apply weight
    totalScore += value * criterion.weight;
  }

  return totalScore;
}
