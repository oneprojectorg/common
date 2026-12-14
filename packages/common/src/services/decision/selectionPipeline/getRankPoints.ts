import { evaluateScoreFormula } from './blockExecutors/ScoreBlock';
import { getPipelineVariables } from './pipelineEngine';
import {
  type ExpressionReads,
  areVariablesStatic,
  getExpressionReads,
  getOnlyTopLevelBlock,
  mergeReads,
} from './pipelineReads';
import { summarizeVotes } from './summarizeVotes';
import type { Block, Expression, ScoreBlock, SelectionPipeline } from './types';

/** Where a pipeline stores the rank points that the count reads back. */
const RANK_POINTS_SCORE_FIELD = 'metadata.rankPoints';

/**
 * The points one vote at each rank adds to a proposal, first rank first, as
 * the pipeline's own score block counts them.
 *
 * Null unless that is a true statement about the pipeline: one top-level
 * block writes the rank points, it reads only the vote counts and values
 * known before the pipeline runs, and the score is the sum of the points of
 * its votes: the formula only adds and scales the counts, and no votes
 * score 0.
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

  const block = getOnlyTopLevelBlock(pipeline.blocks, writesRankPoints);

  // A transform that writes the points gives no formula to read them from.
  if (block?.type !== 'score') {
    return null;
  }

  const variables = getPipelineVariables({ pipeline, settings });
  const reads = getFormulaReads(block);

  if (
    isNormalized(block) ||
    !isSumOfVoteCounts(block) ||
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

  return score([]) === 0 && points.every(Number.isFinite) ? points : null;
}

function writesRankPoints(
  block: Block,
): block is Extract<Block, { type: 'score' | 'transform' }> {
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
    block.formula.flatMap(({ field, expression }) =>
      [typeof field === 'string' ? { field } : field, expression]
        .filter((read) => read !== undefined)
        .map(getExpressionReads),
    ),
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

/**
 * True when the formula only adds the vote counts and scales them by known
 * values. Sampled scores cannot show this: `min(voteCount, 2)` adds up for
 * the first two votes and stops at the third.
 */
function isSumOfVoteCounts(block: ScoreBlock): boolean {
  const terms = Array.isArray(block.formula)
    ? block.formula.map(
        ({ field, expression }) =>
          (typeof field === 'string' ? { field } : field) ?? expression,
      )
    : [block.formula];

  return terms.every(
    (term) => term === undefined || getGrowth(term) !== 'other',
  );
}

/** How an expression grows with the fields it reads. */
function getGrowth(expression: Expression): 'constant' | 'linear' | 'other' {
  if (getExpressionReads(expression).fields.length === 0) {
    return 'constant';
  }

  if ('field' in expression) {
    return 'linear';
  }

  if (!('operands' in expression)) {
    return 'other';
  }

  const [first, ...rest] = expression.operands.map(getGrowth);
  const growths = [first, ...rest];

  switch (expression.operator) {
    case 'add':
    case 'subtract':
      return growths.includes('other') ? 'other' : 'linear';
    case 'multiply':
      return growths.filter((growth) => growth !== 'constant').length === 1 &&
        !growths.includes('other')
        ? 'linear'
        : 'other';
    case 'divide':
      return first === 'linear' && rest.every((growth) => growth === 'constant')
        ? 'linear'
        : 'other';
    default:
      return 'other';
  }
}
