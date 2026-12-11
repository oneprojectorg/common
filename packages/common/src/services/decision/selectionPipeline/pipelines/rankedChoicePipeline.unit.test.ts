import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  buildProposalRow,
  buildVoteAggregation,
} from '../../../../../testing/helpers/proposalRows';
import {
  getPipelineMetadata,
  getSelectionMetadata,
} from '../getPipelineMetadata';
import { executeSelectionPipeline } from '../pipelineEngine';
import type { ExecutionContext, SelectionPipeline } from '../types';
import {
  getRankedChoicePipelineChange,
  rankedChoicePipeline,
} from './rankedChoicePipeline';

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

describe('the places a ranked phase gives when it is left', () => {
  // Each ballot ranks some of the proposals, first choice first.
  const election = fc
    .integer({ min: 1, max: 8 })
    .map((count) => Array.from({ length: count }, (_, index) => `p${index}`))
    .chain((ids) =>
      fc.record({
        ids: fc.constant(ids),
        ballots: fc.array(fc.shuffledSubarray(ids), { maxLength: 12 }),
      }),
    );

  const getPoints = (id: string, ballots: string[][]): number =>
    ballots
      .map((ballot) => ballot.indexOf(id))
      .filter((index) => index >= 0)
      .reduce((sum, index) => sum + Math.max(1, 5 - index), 0);

  const getPlaces = async (
    ids: string[],
    ballots: string[][],
  ): Promise<Array<{ id: string; position: unknown; rankPoints: unknown }>> => {
    const selected = await executeSelectionPipeline(
      rankedChoicePipeline,
      buildContext(
        ids.map((id) => {
          const rankCounts: Seed['rankCounts'] = {};
          for (const ballot of ballots) {
            const rank = ballot.indexOf(id) + 1;
            if (rank > 0) {
              rankCounts[rank] = (rankCounts[rank] ?? 0) + 1;
            }
          }
          return { id, rankCounts };
        }),
      ),
    );

    return [...getSelectionMetadata({ selected, isPlacedByBudget: false })].map(
      ([id, { position, rankPoints }]) => ({ id, position, rankPoints }),
    );
  };

  it('places every proposal once, highest points first, whatever the ballots', async () => {
    await fc.assert(
      fc.asyncProperty(election, async ({ ids, ballots }) => {
        const places = await getPlaces(ids, ballots);

        expect(places.map(({ id }) => id).sort()).toEqual(ids);
        expect(places.map(({ position }) => position)).toEqual(
          ids.map((_, index) => index + 1),
        );
        expect(places.map(({ rankPoints }) => rankPoints)).toEqual(
          places.map(({ id }) => getPoints(id, ballots)),
        );
        const points = places.map(({ id }) => getPoints(id, ballots));
        expect(points).toEqual([...points].sort((left, right) => right - left));
      }),
    );
  });

  it('never moves a proposal down when one more voter ranks it first', async () => {
    await fc.assert(
      fc.asyncProperty(
        election.chain(({ ids, ballots }) =>
          fc.record({
            ids: fc.constant(ids),
            ballots: fc.constant(ballots),
            favorite: fc.constantFrom(...ids),
            others: fc.shuffledSubarray(ids),
          }),
        ),
        async ({ ids, ballots, favorite, others }) => {
          const getPlace = async (cast: string[][]) =>
            (await getPlaces(ids, cast)).findIndex(({ id }) => id === favorite);
          const ballot = [favorite, ...others.filter((id) => id !== favorite)];

          expect(await getPlace([...ballots, ballot])).toBeLessThanOrEqual(
            await getPlace(ballots),
          );
        },
      ),
    );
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
