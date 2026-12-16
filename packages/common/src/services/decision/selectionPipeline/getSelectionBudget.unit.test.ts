import { describe, expect, it } from 'vitest';

import { getSelectionBudget } from './getSelectionBudget';
import { rankedChoiceBudgetPipeline } from './pipelines/rankedChoiceBudgetPipeline';
import type { Block, SelectionPipeline } from './types';

const pipelineOf = (...blocks: Block[]): SelectionPipeline => ({
  version: '1.0.0',
  blocks,
});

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

  it('reads a budget the block states as a number', () => {
    expect(
      getSelectionBudget({
        pipeline: pipelineOf({ id: 'fit', type: 'budget', budget: 400 }),
        settings: {},
      }),
    ).toBe(400);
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
    expect(
      getSelectionBudget({
        pipeline: pipelineOf({ id: 'all', type: 'limit', count: 10 }),
        settings: { budget: 500 },
      }),
    ).toBeNull();
  });

  it('returns null for a budget of zero or one that is not finite', () => {
    for (const budget of [0, Number.POSITIVE_INFINITY, Number.NaN, -5]) {
      expect(
        getSelectionBudget({
          pipeline: rankedChoiceBudgetPipeline,
          settings: { budget },
        }),
      ).toBeNull();
    }
  });

  it('returns null when the budget is a variable that an earlier block computes', () => {
    const pipeline = pipelineOf(
      {
        id: 'halve',
        type: 'compute',
        computations: {
          share: {
            operator: 'divide',
            operands: [{ variable: '$budget' }, { value: 2 }],
          },
        },
      },
      { id: 'fit', type: 'budget', budget: { variable: '$share' } },
    );

    expect(
      getSelectionBudget({ pipeline, settings: { budget: 500 } }),
    ).toBeNull();
    // A setting of the same name does not make the computed value known.
    expect(
      getSelectionBudget({ pipeline, settings: { budget: 500, share: 500 } }),
    ).toBeNull();
  });

  it('returns null when the budget reads the output of an earlier block or a field', () => {
    const limit: Block = {
      id: 'top',
      type: 'limit',
      count: 3,
      output: 'shortlist',
    };

    expect(
      getSelectionBudget({
        pipeline: pipelineOf(limit, {
          id: 'fit',
          type: 'budget',
          budget: {
            operator: 'add',
            operands: [{ variable: '$shortlist' }, { value: 100 }],
          },
        }),
        settings: {},
      }),
    ).toBeNull();
    expect(
      getSelectionBudget({
        pipeline: pipelineOf({
          id: 'fit',
          type: 'budget',
          budget: {
            operator: 'add',
            operands: [{ field: 'variables.reserve' }, { value: 100 }],
          },
        }),
        settings: { reserve: 50 },
      }),
    ).toBeNull();
  });

  it('returns null when the pipeline has a second budget block', () => {
    const pipeline = pipelineOf(
      { id: 'first', type: 'budget', budget: 400 },
      { id: 'second', type: 'budget', budget: 100 },
    );

    expect(getSelectionBudget({ pipeline, settings: {} })).toBeNull();
  });
});
