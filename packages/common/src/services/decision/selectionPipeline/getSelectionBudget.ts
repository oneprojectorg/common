import { getBudgetAmount } from './blockExecutors/BudgetBlock';
import { getPipelineVariables } from './pipelineEngine';
import type { Block, BudgetBlock, SelectionPipeline } from './types';

/**
 * The amount the pipeline's budget block spends, read from the phase settings
 * as the block itself reads it. Null when the pipeline has no budget block at
 * its top level, or when the amount is not known before the pipeline runs.
 */
export function getSelectionBudget({
  pipeline,
  settings,
}: {
  pipeline: SelectionPipeline | undefined;
  settings: Record<string, unknown>;
}): number | null {
  const block = pipeline?.blocks.find(isBudgetBlock);

  if (!pipeline || !block) {
    return null;
  }

  return getBudgetAmount({
    block,
    context: {
      variables: getPipelineVariables({ pipeline, settings }),
      outputs: {},
    },
  });
}

function isBudgetBlock(block: Block): block is BudgetBlock {
  return block.type === 'budget';
}
