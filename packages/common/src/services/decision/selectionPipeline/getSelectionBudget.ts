import { getBudgetAmount } from './blockExecutors/BudgetBlock';
import { getPipelineVariables } from './pipelineEngine';
import {
  areVariablesStatic,
  getExpressionReads,
  getOnlyTopLevelBlock,
} from './pipelineReads';
import type { Block, BudgetBlock, SelectionPipeline } from './types';

/**
 * The amount the pipeline's budget block spends, read from the phase settings
 * as the block itself reads it.
 *
 * Null unless the amount is known before the pipeline runs: one top-level
 * budget block, whose amount is a number or reads only phase settings and
 * pipeline defaults, and comes to a finite amount above zero.
 */
export function getSelectionBudget({
  pipeline,
  settings,
}: {
  pipeline: SelectionPipeline | undefined;
  settings: Record<string, unknown>;
}): number | null {
  if (!pipeline) {
    return null;
  }

  const block = getOnlyTopLevelBlock(pipeline.blocks, isBudgetBlock);

  if (!block) {
    return null;
  }

  const variables = getPipelineVariables({ pipeline, settings });

  if (typeof block.budget !== 'number') {
    const reads = getExpressionReads(block.budget);

    if (
      reads.fields.length > 0 ||
      !areVariablesStatic({
        names: reads.variables,
        variables,
        blocks: pipeline.blocks,
      })
    ) {
      return null;
    }
  }

  const amount = getBudgetAmount({
    block,
    context: { variables, outputs: {} },
  });

  return amount !== null && amount > 0 ? amount : null;
}

function isBudgetBlock(block: Block): block is BudgetBlock {
  return block.type === 'budget';
}
