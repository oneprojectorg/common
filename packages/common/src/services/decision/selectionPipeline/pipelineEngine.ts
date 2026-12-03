import type { Proposal } from '@op/db/schema';
import { logger } from '@op/logging';

import { CommonError } from '../../../utils';
import { getBlockExecutor } from './blockExecutors';
import { evaluateExpression } from './expressionEvaluator';
import type { BranchBlock, ExecutionContext, SelectionPipeline } from './types';

/** The pipeline's variables are defaults; the phase settings override them. */
export function getPipelineVariables({
  pipeline,
  settings,
}: {
  pipeline: Pick<SelectionPipeline, 'variables'>;
  settings: Record<string, unknown>;
}): Record<string, unknown> {
  return { ...pipeline.variables, ...settings };
}

/**
 * Execute a selection pipeline
 */
export async function executeSelectionPipeline(
  pipeline: SelectionPipeline,
  context: ExecutionContext,
): Promise<Proposal[]> {
  try {
    context.variables = getPipelineVariables({
      pipeline,
      settings: context.variables,
    });

    // Execute blocks sequentially
    let currentProposals = context.proposals;
    let previousOutput = 'proposals'; // Default input name

    for (const block of pipeline.blocks) {
      // Determine input source
      const inputName = block.input || previousOutput;
      const inputProposals =
        inputName === 'proposals'
          ? currentProposals
          : Array.isArray(context.outputs[inputName])
            ? context.outputs[inputName]
            : currentProposals;

      // Create execution context for this block
      const blockContext: ExecutionContext = {
        ...context,
        proposals: inputProposals,
      };

      // Get and execute the block executor
      const executor = getBlockExecutor(block);
      const result = await executor.execute(block, blockContext);

      // Update current proposals
      currentProposals = result.proposals;
      if (result.walked) {
        context.walked = result.walked;
      }

      // Store output
      const outputName = block.output || `block_${block.id}_output`;
      context.outputs[outputName] =
        result.output !== undefined ? result.output : result.proposals;
      previousOutput = outputName;

      // Merge variables
      if (result.variables) {
        context.variables = {
          ...context.variables,
          ...result.variables,
        };
      }

      // Handle branch blocks specially
      if (block.type === 'branch') {
        const branchBlock = block as BranchBlock;
        currentProposals = await executeBranchBlock(
          branchBlock,
          blockContext,
          context,
        );
      }
    }

    // Return the final output
    if (pipeline.output) {
      const finalOutput = context.outputs[pipeline.output];
      return Array.isArray(finalOutput) ? finalOutput : currentProposals;
    }

    return currentProposals;
  } catch (error) {
    if (error instanceof CommonError) {
      throw error;
    }
    logger.error('Error executing pipeline', { error });
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error';
    throw new CommonError(`Pipeline execution failed: ${errorMessage}`);
  }
}

/**
 * Execute a branch block with nested pipelines
 */
async function executeBranchBlock(
  block: BranchBlock,
  blockContext: ExecutionContext,
  parentContext: ExecutionContext,
): Promise<Proposal[]> {
  const expressionContext = { ...blockContext, record: blockContext };

  // A nested run works on its own copy of the context, so what its blocks
  // leave there has to be handed back: without it a budget inside a branch
  // selects proposals but the transition keeps no count for them.
  const runNested = async (
    blocks: SelectionPipeline['blocks'],
  ): Promise<Proposal[]> => {
    const nestedContext: ExecutionContext = {
      ...blockContext,
      outputs: { ...blockContext.outputs },
      variables: { ...blockContext.variables },
    };
    const results = await executeSelectionPipeline(
      { version: '1.0.0', blocks },
      nestedContext,
    );

    if (nestedContext.walked) {
      parentContext.walked = nestedContext.walked;
    }

    return results;
  };

  // Check each branch condition
  for (const branch of block.branches) {
    const conditionResult = evaluateExpression(
      branch.condition,
      expressionContext,
    );

    if (conditionResult) {
      const branchResults = await runNested(branch.blocks);

      // Store branch output
      if (branch.output) {
        parentContext.outputs[branch.output] = branchResults;
      }

      return branchResults;
    }
  }

  // Execute default branch if no condition matched
  if (block.default) {
    const defaultResults = await runNested(block.default.blocks);

    // Store default output
    if (block.default.output) {
      parentContext.outputs[block.default.output] = defaultResults;
    }

    return defaultResults;
  }

  // No branch matched and no default - return original proposals
  return blockContext.proposals;
}
