import { describe, expect, it } from 'vitest';

import { getRankPoints } from './getRankPoints';
import { rankedChoiceBudgetPipeline } from './pipelines/rankedChoiceBudgetPipeline';
import type { Block, ScoreBlock, SelectionPipeline } from './types';

const rankPointsBlock = (
  formula: ScoreBlock['formula'],
  id = 'points',
): ScoreBlock => ({
  id,
  type: 'score',
  scoreField: 'metadata.rankPoints',
  formula,
});

const pipelineOf = (...blocks: Block[]): SelectionPipeline => ({
  version: '1.0.0',
  blocks,
});

const read = (pipeline: SelectionPipeline, rankCount = 3) =>
  getRankPoints({ pipeline, settings: {}, rankCount });

describe('getRankPoints', () => {
  it('reads the points of each rank from the ranked-choice pipeline', () => {
    expect(read(rankedChoiceBudgetPipeline, 5)).toEqual([5, 4, 3, 2, 1]);
  });

  it('gives a rank past the fourth the one point the pipeline counts for it', () => {
    expect(read(rankedChoiceBudgetPipeline, 7)).toEqual([5, 4, 3, 2, 1, 1, 1]);
  });

  it('follows a pipeline that weighs the ranks differently', () => {
    const pipeline = pipelineOf(
      rankPointsBlock([
        { field: 'voteData.rankCounts.1', weight: 10 },
        { field: 'voteData.rankCounts.2', weight: 3 },
      ]),
    );

    expect(read(pipeline)).toEqual([10, 3, 0]);
  });

  it('counts a weight that a phase setting holds', () => {
    const pipeline = pipelineOf(
      rankPointsBlock({
        operator: 'multiply',
        operands: [
          { field: 'voteData.rankCounts.1' },
          { variable: '$firstChoicePoints' },
        ],
      }),
    );

    expect(
      getRankPoints({
        pipeline,
        settings: { firstChoicePoints: 7 },
        rankCount: 2,
      }),
    ).toEqual([7, 0]);
  });

  it('returns null when the phase has no pipeline', () => {
    expect(
      getRankPoints({ pipeline: undefined, settings: {}, rankCount: 5 }),
    ).toBeNull();
  });

  it('returns null when the pipeline scores no rank points', () => {
    expect(
      read(pipelineOf({ id: 'all', type: 'limit', count: 10 })),
    ).toBeNull();
  });

  it('returns null when a rank is worth a share that depends on the other proposals', () => {
    const pipeline = pipelineOf(
      rankPointsBlock([
        { field: 'voteData.rankCounts.1', weight: 5, normalize: true },
      ]),
    );

    expect(read(pipeline)).toBeNull();
  });

  it('returns null when a criterion is inverted, so a proposal with no votes scores', () => {
    const pipeline = pipelineOf(
      rankPointsBlock([
        { field: 'voteData.rankCounts.1', weight: 5, invert: true },
      ]),
    );

    expect(read(pipeline)).toBeNull();
  });

  it('returns null when the formula adds a constant', () => {
    const pipeline = pipelineOf(
      rankPointsBlock({
        operator: 'add',
        operands: [{ field: 'voteData.rankCounts.1' }, { value: 2 }],
      }),
    );

    expect(read(pipeline)).toBeNull();
  });

  it('returns null when a second vote is not worth what the first is', () => {
    const pipeline = pipelineOf(
      rankPointsBlock({
        operator: 'divide',
        operands: [
          { field: 'voteData.rankCounts.1' },
          { field: 'voteData.voteCount' },
        ],
      }),
    );

    expect(read(pipeline)).toBeNull();
  });

  it('returns null when the points stop adding up after the votes a sample counts', () => {
    const pipeline = pipelineOf(
      rankPointsBlock({
        function: 'min',
        arguments: [{ field: 'voteData.voteCount' }, { value: 2 }],
      }),
    );

    expect(read(pipeline)).toBeNull();
  });

  it('returns null when a count is multiplied by a count', () => {
    const pipeline = pipelineOf(
      rankPointsBlock({
        operator: 'multiply',
        operands: [
          { field: 'voteData.rankCounts.1' },
          { field: 'voteData.rankCounts.1' },
        ],
      }),
    );

    expect(read(pipeline)).toBeNull();
  });

  it('returns null when the formula reads a field of the proposal', () => {
    const pipeline = pipelineOf(
      rankPointsBlock([
        { field: 'voteData.rankCounts.1', weight: 5 },
        { field: 'proposalData.bonus', weight: 1 },
      ]),
    );

    expect(read(pipeline)).toBeNull();
  });

  it('returns null when the formula reads a variable that an earlier block computes', () => {
    const formula: ScoreBlock['formula'] = {
      operator: 'multiply',
      operands: [{ field: 'voteData.rankCounts.1' }, { variable: '$weight' }],
    };
    const compute: Block = {
      id: 'weigh',
      type: 'compute',
      computations: { weight: { value: 9 } },
    };

    expect(read(pipelineOf(compute, rankPointsBlock(formula)))).toBeNull();
    // A setting of the same name does not make the computed value known.
    expect(
      getRankPoints({
        pipeline: pipelineOf(compute, rankPointsBlock(formula)),
        settings: { weight: 2 },
        rankCount: 3,
      }),
    ).toBeNull();
  });

  it('returns null when two blocks write the rank points', () => {
    const pipeline = pipelineOf(
      rankPointsBlock([{ field: 'voteData.rankCounts.1', weight: 5 }]),
      rankPointsBlock(
        [{ field: 'voteData.rankCounts.1', weight: 2 }],
        'points-again',
      ),
    );

    expect(read(pipeline)).toBeNull();
  });

  it('returns null when the only block that writes the rank points is inside a branch', () => {
    const pipeline = pipelineOf({
      id: 'maybe',
      type: 'branch',
      branches: [
        {
          condition: { value: true },
          blocks: [
            rankPointsBlock([{ field: 'voteData.rankCounts.1', weight: 5 }]),
          ],
        },
      ],
    });

    expect(read(pipeline)).toBeNull();
  });

  it('returns null when a rank is worth an amount that is not finite', () => {
    const pipeline = pipelineOf(
      rankPointsBlock({
        operator: 'multiply',
        operands: [
          { field: 'voteData.rankCounts.1' },
          { operator: 'power', operands: [{ value: 10 }, { value: 400 }] },
        ],
      }),
    );

    expect(read(pipeline)).toBeNull();
  });
});
