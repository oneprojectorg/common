import { evaluateScoreFormula } from './blockExecutors/ScoreBlock';
import { getPipelineVariables } from './pipelineEngine';
import { summarizeVotes } from './summarizeVotes';
import type { Block, ScoreBlock, SelectionPipeline } from './types';

/** Where a pipeline stores the rank points that the count reads back. */
const RANK_POINTS_SCORE_FIELD = 'metadata.rankPoints';

/**
 * The points one vote at each rank adds to a proposal, first rank first, as
 * the pipeline's own score block counts them. Null when the pipeline has no
 * rank-point score, or when its score depends on the other proposals.
 */
export function getRankPoints({
  pipeline,
  settings,
  rankCount,
}: {
  pipeline: SelectionPipeline | undefined;
  settings: Record<string, unknown>;
  rankCount: number;
}): number[] | null {
  const block = pipeline?.blocks.find(isRankPointsBlock);

  if (!pipeline || !block || isNormalized(block)) {
    return null;
  }

  const variables = getPipelineVariables({ pipeline, settings });

  return Array.from({ length: rankCount }, (_, index) =>
    evaluateScoreFormula({
      formula: block.formula,
      recordContext: {
        record: {
          voteData: summarizeVotes([{ voteData: null, rank: index + 1 }]),
        },
        variables,
        outputs: {},
      },
      normalizeValue: (value) => value,
    }),
  );
}

function isRankPointsBlock(block: Block): block is ScoreBlock {
  return block.type === 'score' && block.scoreField === RANK_POINTS_SCORE_FIELD;
}

function isNormalized(block: ScoreBlock): boolean {
  return (
    Array.isArray(block.formula) &&
    block.formula.some((criterion) => criterion.normalize === true)
  );
}
