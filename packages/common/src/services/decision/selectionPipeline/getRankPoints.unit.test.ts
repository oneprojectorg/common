import { describe, expect, it } from 'vitest';

import { getRankPoints } from './getRankPoints';
import { rankedChoiceBudgetPipeline } from './rankedChoiceBudgetPipeline';
import type { SelectionPipeline } from './types';

describe('getRankPoints', () => {
  it('reads the points of each rank from the ranked-choice pipeline', () => {
    expect(
      getRankPoints({
        pipeline: rankedChoiceBudgetPipeline,
        settings: {},
        rankCount: 5,
      }),
    ).toEqual([5, 4, 3, 2, 1]);
  });

  it('gives a rank past the fourth the one point the pipeline counts for it', () => {
    expect(
      getRankPoints({
        pipeline: rankedChoiceBudgetPipeline,
        settings: {},
        rankCount: 7,
      }),
    ).toEqual([5, 4, 3, 2, 1, 1, 1]);
  });

  it('follows a pipeline that weighs the ranks differently', () => {
    const pipeline: SelectionPipeline = {
      version: '1.0.0',
      blocks: [
        {
          id: 'points',
          type: 'score',
          scoreField: 'metadata.rankPoints',
          formula: [
            { field: 'voteData.rankCounts.1', weight: 10 },
            { field: 'voteData.rankCounts.2', weight: 3 },
          ],
        },
      ],
    };

    expect(getRankPoints({ pipeline, settings: {}, rankCount: 3 })).toEqual([
      10, 3, 0,
    ]);
  });

  it('returns null when the phase has no pipeline', () => {
    expect(
      getRankPoints({ pipeline: undefined, settings: {}, rankCount: 5 }),
    ).toBeNull();
  });

  it('returns null when the pipeline scores no rank points', () => {
    const pipeline: SelectionPipeline = {
      version: '1.0.0',
      blocks: [{ id: 'all', type: 'limit', count: 10 }],
    };

    expect(getRankPoints({ pipeline, settings: {}, rankCount: 5 })).toBeNull();
  });

  it('returns null when a rank is worth a share that depends on the other proposals', () => {
    const pipeline: SelectionPipeline = {
      version: '1.0.0',
      blocks: [
        {
          id: 'points',
          type: 'score',
          scoreField: 'metadata.rankPoints',
          formula: [
            { field: 'voteData.rankCounts.1', weight: 5, normalize: true },
          ],
        },
      ],
    };

    expect(getRankPoints({ pipeline, settings: {}, rankCount: 5 })).toBeNull();
  });
});
