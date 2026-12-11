import { isDeepStrictEqual } from 'node:util';

import type { PhaseRules } from '../../schemas/types';
import { isRankedVoting } from '../../utils/phaseSettings';
import type { SelectionPipeline } from '../types';

interface RankedChoicePhase {
  rules?: Pick<PhaseRules, 'voting'>;
  selectionPipeline?: SelectionPipeline;
}

/** Every proposal passes, ordered by the points of its ranks. */
export const rankedChoicePipeline: SelectionPipeline = {
  version: '1.0.0',
  blocks: [
    {
      id: 'rank-points',
      type: 'score',
      name: 'Ranked-choice points',
      scoreField: 'metadata.rankPoints',
      formula: [
        { field: 'voteData.rankCounts.1', weight: 5 },
        { field: 'voteData.rankCounts.2', weight: 4 },
        { field: 'voteData.rankCounts.3', weight: 3 },
        { field: 'voteData.rankCounts.4', weight: 2 },
        {
          expression: {
            operator: 'subtract',
            operands: [
              { field: 'voteData.rankedVoteCount' },
              { field: 'voteData.rankCounts.1' },
              { field: 'voteData.rankCounts.2' },
              { field: 'voteData.rankCounts.3' },
              { field: 'voteData.rankCounts.4' },
            ],
          },
          weight: 1,
        },
      ],
    },
    {
      id: 'sort-by-rank-points',
      type: 'sort',
      name: 'Order by points, then votes, then earliest submission',
      sortBy: [
        { field: 'metadata.rankPoints', order: 'desc' },
        { field: 'voteData.voteCount', order: 'desc' },
        { field: 'createdAt', order: 'asc' },
      ],
    },
  ],
};

/**
 * What a save that turns ranked voting on or off does to the phase's pipeline.
 * A phase gets the pipeline only when it has none, and loses only this one, so
 * a pipeline someone composed stays.
 */
export function getRankedChoicePipelineChange({
  before,
  after,
}: {
  before: RankedChoicePhase;
  after: RankedChoicePhase;
}): 'attach' | 'remove' | undefined {
  const isRanked = isRankedVoting(after);

  if (isRanked === isRankedVoting(before)) {
    return undefined;
  }
  if (isRanked) {
    return after.selectionPipeline === undefined ? 'attach' : undefined;
  }

  return isDeepStrictEqual(after.selectionPipeline, rankedChoicePipeline)
    ? 'remove'
    : undefined;
}
