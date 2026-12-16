import type { Block, Expression } from './types';

export interface ExpressionReads {
  /** Paths read from the record. */
  fields: string[];
  /** Names read from the variables, then the block outputs; no `$` prefix. */
  variables: string[];
}

/** Everything an expression reads, wherever it is nested. */
export function getExpressionReads(expression: Expression): ExpressionReads {
  if ('field' in expression) {
    return { fields: [expression.field], variables: [] };
  }

  if ('variable' in expression) {
    const name = expression.variable.startsWith('$')
      ? expression.variable.slice(1)
      : expression.variable;
    return { fields: [], variables: [name] };
  }

  if ('value' in expression) {
    return { fields: [], variables: [] };
  }

  return mergeReads(getOperands(expression).map(getExpressionReads));
}

export function mergeReads(reads: ExpressionReads[]): ExpressionReads {
  return {
    fields: reads.flatMap(({ fields }) => fields),
    variables: reads.flatMap(({ variables }) => variables),
  };
}

/** Every block of the pipeline, with the blocks nested in its branches. */
export function getAllBlocks(blocks: Block[]): Block[] {
  return blocks.flatMap((block) =>
    block.type === 'branch'
      ? [
          block,
          ...block.branches.flatMap((branch) => getAllBlocks(branch.blocks)),
          ...getAllBlocks(block.default?.blocks ?? []),
        ]
      : [block],
  );
}

/**
 * The one block of the pipeline that matches, when it is at the top level.
 * Null when several match, or when the match is inside a branch: that block
 * runs for some selections only.
 */
export function getOnlyTopLevelBlock<Match extends Block>(
  blocks: Block[],
  matches: (block: Block) => block is Match,
): Match | null {
  const matching = getAllBlocks(blocks).filter(matches);
  const [block] = matching;

  return matching.length === 1 && block && blocks.includes(block)
    ? block
    : null;
}

/**
 * True when every name is a phase setting or a pipeline default that no
 * compute block replaces, so its value is known before the pipeline runs.
 */
export function areVariablesStatic({
  names,
  variables,
  blocks,
}: {
  names: string[];
  variables: Record<string, unknown>;
  blocks: Block[];
}): boolean {
  const computed = new Set(
    getAllBlocks(blocks).flatMap((block) =>
      block.type === 'compute' ? Object.keys(block.computations) : [],
    ),
  );

  return names.every((name) => name in variables && !computed.has(name));
}

function getOperands(
  expression: Exclude<
    Expression,
    { field: string } | { variable: string } | { value: unknown }
  >,
): Expression[] {
  if ('left' in expression) {
    return [expression.left, expression.right];
  }

  if ('operands' in expression) {
    return expression.operands;
  }

  if ('arguments' in expression) {
    return expression.arguments;
  }

  return [
    ...(expression.and ?? []),
    ...(expression.or ?? []),
    ...(expression.not ? [expression.not] : []),
  ];
}
