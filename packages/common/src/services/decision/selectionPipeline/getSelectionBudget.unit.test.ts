import { describe, expect, it } from 'vitest';

import { getSelectionBudget } from './getSelectionBudget';
import { rankedChoiceBudgetPipeline } from './rankedChoiceBudgetPipeline';
import type { SelectionPipeline } from './types';

describe('getSelectionBudget', () => {
  it('reads the budget the ranked-choice pipeline spends from the phase settings', () => {
    expect(
      getSelectionBudget({
        pipeline: rankedChoiceBudgetPipeline,
        settings: { budget: 1_000_000 },
      }),
    ).toBe(1_000_000);
  });

  it('prefers the phase settings over the default the pipeline declares', () => {
    const pipeline: SelectionPipeline = {
      ...rankedChoiceBudgetPipeline,
      variables: { budget: 10 },
    };

    expect(getSelectionBudget({ pipeline, settings: {} })).toBe(10);
    expect(getSelectionBudget({ pipeline, settings: { budget: 250 } })).toBe(
      250,
    );
  });

  it('returns null when the phase settings hold no budget', () => {
    expect(
      getSelectionBudget({
        pipeline: rankedChoiceBudgetPipeline,
        settings: {},
      }),
    ).toBeNull();
  });

  it('returns null when the pipeline spends no budget', () => {
    const pipeline: SelectionPipeline = {
      version: '1.0.0',
      blocks: [{ id: 'all', type: 'limit', count: 10 }],
    };

    expect(
      getSelectionBudget({ pipeline, settings: { budget: 500 } }),
    ).toBeNull();
  });
});
