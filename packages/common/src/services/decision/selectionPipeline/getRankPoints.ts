import { evaluateScoreFormula } from './blockExecutors/ScoreBlock';
import { getPipelineVariables } from './pipelineEngine';
import {
  type ExpressionReads,
  areVariablesStatic,
  getAllBlocks,
  getExpressionReads,
  mergeReads,
} from './pipelineReads';
import { summarizeVotes } from './summarizeVotes';
import type { Block, ScoreBlock, SelectionPipeline } from './types';

/** Where a pipeline stores the rank points that the count reads back. */
const RANK_POINTS_SCORE_FIELD = 'metadata.rankPoints';

// Sums of fractional weights differ in the last bits.
const TOLERANCE = 1e-9;

/**
 * The points one vote at each rank adds to a proposal, first rank first, as
 * the pipeline's own score block counts them.
 *
 * Null unless that is a true statement about the pipeline: one top-level
 * block writes the rank points, it reads only the vote counts and values
 * known before the pipeline runs, and the score is the sum of the points of
 * its votes (no votes score 0, and two votes score the sum of each).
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
  if (!pipeline) {
    return null;
  }

  const block = getOnlyRankPointsBlock(pipeline.blocks);

  if (!block) {
    return null;
  }

  const variables = getPipelineVariables({ pipeline, settings });
  const reads = getFormulaReads(block);

  if (
    isNormalized(block) ||
    !reads.fields.every(isVoteCountField) ||
    !areVariablesStatic({
      names: reads.variables,
      variables,
      blocks: pipeline.blocks,
    })
  ) {
    return null;
  }

  const score = (ranks: number[]): number =>
    evaluateScoreFormula({
      formula: block.formula,
      recordContext: {
        record: {
          voteData: summarizeVotes(
            ranks.map((rank) => ({ voteData: null, rank })),
          ),
        },
        variables,
        outputs: {},
      },
      normalizeValue: (value) => value,
    });

  const ranks = Array.from({ length: rankCount }, (_, index) => index + 1);
  const points = ranks.map((rank) => score([rank]));

  const isSumOfVotes =
    score([]) === 0 &&
    points.every(Number.isFinite) &&
    ranks.every((rank, index) =>
      ranks
        .slice(index)
        .every((other, offset) =>
          isClose(
            score([rank, other]),
            (points[index] ?? Number.NaN) +
              (points[index + offset] ?? Number.NaN),
          ),
        ),
    );

  return isSumOfVotes ? points : null;
}

function getOnlyRankPointsBlock(blocks: Block[]): ScoreBlock | null {
  const writers = getAllBlocks(blocks).filter(writesRankPoints);
  const [writer] = writers;

  // A writer inside a branch runs for some selections only.
  return writers.length === 1 &&
    writer?.type === 'score' &&
    blocks.includes(writer)
    ? writer
    : null;
}

function writesRankPoints(block: Block): boolean {
  if (block.type === 'score') {
    return block.scoreField === RANK_POINTS_SCORE_FIELD;
  }

  return (
    block.type === 'transform' &&
    RANK_POINTS_SCORE_FIELD in block.transformations
  );
}

function getFormulaReads(block: ScoreBlock): ExpressionReads {
  if (!Array.isArray(block.formula)) {
    return getExpressionReads(block.formula);
  }

  return mergeReads(
    block.formula.flatMap(({ field, expression }) => [
      ...(field === undefined
        ? []
        : [
            typeof field === 'string'
              ? { fields: [field], variables: [] }
              : getExpressionReads(field),
          ]),
      ...(expression ? [getExpressionReads(expression)] : []),
    ]),
  );
}

function isVoteCountField(field: string): boolean {
  return (
    field === 'voteData.voteCount' ||
    field === 'voteData.rankedVoteCount' ||
    field.startsWith('voteData.rankCounts.')
  );
}

function isNormalized(block: ScoreBlock): boolean {
  return (
    Array.isArray(block.formula) &&
    block.formula.some((criterion) => criterion.normalize === true)
  );
}

function isClose(actual: number, expected: number): boolean {
  return (
    Number.isFinite(actual) &&
    Number.isFinite(expected) &&
    Math.abs(actual - expected) <=
      TOLERANCE * Math.max(1, Math.abs(actual), Math.abs(expected))
  );
}
