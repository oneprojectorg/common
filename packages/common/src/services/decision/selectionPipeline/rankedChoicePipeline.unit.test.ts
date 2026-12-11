import { describe, expect, it } from 'vitest';

import {
  buildProposalRow,
  buildVoteAggregation,
} from '../../../../testing/helpers/proposalRows';
import { getPipelineMetadata } from './getPipelineMetadata';
import { executeSelectionPipeline } from './pipelineEngine';
import {
  getRankedChoicePipelineChange,
  rankedChoicePipeline,
} from './rankedChoicePipeline';
import type { ExecutionContext, SelectionPipeline } from './types';

interface Seed {
  id: string;
  rankCounts: { [rank: number]: number };
}

function buildContext(seeds: Seed[]): ExecutionContext {
  return {
    proposals: seeds.map(({ id }) => buildProposalRow({ id })),
    voteData: Object.fromEntries(
      seeds.map(({ id, rankCounts }) => {
        const rankedVoteCount = Object.values(rankCounts).reduce(
          (sum, count) => sum + count,
          0,
        );
        return [
          id,
          buildVoteAggregation({
            proposalId: id,
            rankCounts,
            rankedVoteCount,
            voteCount: rankedVoteCount,
          }),
        ];
      }),
    ),
    variables: {},
    outputs: {},
  };
}

describe('rankedChoicePipeline', () => {
  it('passes every proposal in points order with no budget set', async () => {
    const selected = await executeSelectionPipeline(
      rankedChoicePipeline,
      buildContext([
        { id: 'unranked', rankCounts: {} },
        { id: 'second', rankCounts: { 2: 2 } },
        { id: 'first', rankCounts: { 1: 2 } },
      ]),
    );

    expect(
      selected.map((proposal) => [
        proposal.id,
        getPipelineMetadata(proposal).rankPoints,
      ]),
    ).toEqual([
      ['first', 10],
      ['second', 8],
      ['unranked', 0],
    ]);
  });
});

describe('getRankedChoicePipelineChange', () => {
  const ranked = { rules: { voting: { submit: true, ranked: true } } };
  const simple = { rules: { voting: { submit: true } } };
  const passAll: SelectionPipeline = { version: '1.0.0', blocks: [] };

  it('attaches the pipeline when a phase with none turns ranked', () => {
    expect(
      getRankedChoicePipelineChange({ before: simple, after: ranked }),
    ).toBe('attach');
    expect(getRankedChoicePipelineChange({ before: {}, after: ranked })).toBe(
      'attach',
    );
  });

  it('keeps the pipeline a phase already has when it turns ranked', () => {
    expect(
      getRankedChoicePipelineChange({
        before: { ...simple, selectionPipeline: passAll },
        after: { ...ranked, selectionPipeline: passAll },
      }),
    ).toBeUndefined();
  });

  it('removes the pipeline when the phase stops being ranked', () => {
    expect(
      getRankedChoicePipelineChange({
        before: { ...ranked, selectionPipeline: rankedChoicePipeline },
        // Stored JSON comes back as a copy, not this object.
        after: {
          ...simple,
          selectionPipeline: structuredClone(rankedChoicePipeline),
        },
      }),
    ).toBe('remove');
  });

  it('keeps another pipeline when the phase stops being ranked', () => {
    expect(
      getRankedChoicePipelineChange({
        before: { ...ranked, selectionPipeline: passAll },
        after: { ...simple, selectionPipeline: passAll },
      }),
    ).toBeUndefined();
    expect(
      getRankedChoicePipelineChange({ before: ranked, after: simple }),
    ).toBeUndefined();
  });

  it('changes nothing when a save leaves the ranked rule as it was', () => {
    expect(
      getRankedChoicePipelineChange({ before: ranked, after: ranked }),
    ).toBeUndefined();
    expect(
      getRankedChoicePipelineChange({
        before: { ...simple, selectionPipeline: rankedChoicePipeline },
        after: { ...simple, selectionPipeline: rankedChoicePipeline },
      }),
    ).toBeUndefined();
  });
});
