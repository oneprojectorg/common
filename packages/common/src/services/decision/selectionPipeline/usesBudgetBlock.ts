import { getAllBlocks } from './pipelineReads';
import type { Block } from './types';

export function usesBudgetBlock(blocks: Block[]): boolean {
  return getAllBlocks(blocks).some((block) => block.type === 'budget');
}
