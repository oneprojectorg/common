import { rankedChoicePipeline } from './rankedChoicePipeline';
import type { SelectionPipeline } from './types';

export const rankedChoiceBudgetPipeline: SelectionPipeline = {
  version: '1.0.0',
  blocks: [
    ...rankedChoicePipeline.blocks,
    {
      id: 'fit-budget',
      type: 'budget',
      name: 'Accept proposals while the budget lasts',
      budget: { variable: 'budget' },
    },
  ],
};
