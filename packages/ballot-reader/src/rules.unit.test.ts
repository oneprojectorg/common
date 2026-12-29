import type { ExternalBallotBatchSnapshot } from '@op/types/externalBallotBatch';
import type { ExternalBallotReading } from '@op/types/externalBallotScan';
import { describe, expect, it } from 'vitest';

import { checkBallotRules, parseFormattedAmount } from './rules';

const proposals = ['$150,000', '$200,000', null, '$45,000'].map(
  (cost, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index}`,
    shortCode: index,
    title: `Proposal ${index}`,
    cost,
  }),
);

const unranked: ExternalBallotBatchSnapshot = {
  decisionName: 'Decision',
  categoryName: null,
  isRanked: false,
  rankCount: 2,
  rankPoints: null,
  budget: null,
  voterBudget: null,
  proposals,
};

const ranked: ExternalBallotBatchSnapshot = {
  ...unranked,
  isRanked: true,
  rankCount: 3,
  rankPoints: [3, 2, 1],
};

const filled = (
  cells: [rowIndex: number, rankIndex: number][],
): ExternalBallotReading['marks'] =>
  cells.map(([rowIndex, rankIndex]) => ({
    proposalId: proposals[rowIndex]?.id ?? '',
    rowIndex,
    rankIndex,
    fillRatio: 0.9,
    state: 'filled',
  }));

describe('checkBallotRules', () => {
  it('accepts up to the rank count of marks on a ballot without ranks', () => {
    expect(
      checkBallotRules(
        unranked,
        filled([
          [0, 0],
          [3, 0],
        ]),
      ),
    ).toEqual([]);
    expect(checkBallotRules(unranked, [])).toEqual([]);
  });

  it('flags more marks than the rank count on a ballot without ranks', () => {
    expect(
      checkBallotRules(
        unranked,
        filled([
          [0, 0],
          [1, 0],
          [3, 0],
        ]),
      ),
    ).toEqual(['too_many_choices']);
  });

  it('ignores circles that are not filled', () => {
    const marks = filled([
      [0, 0],
      [1, 0],
      [3, 0],
    ]).map((mark, index) =>
      index === 0 ? { ...mark, state: 'ambiguous' as const } : mark,
    );

    expect(checkBallotRules(unranked, marks)).toEqual([]);
  });

  it('accepts one rank per row and one row per rank', () => {
    expect(
      checkBallotRules(
        ranked,
        filled([
          [2, 0],
          [0, 1],
          [3, 2],
        ]),
      ),
    ).toEqual([]);
  });

  it('flags two ranks in one row', () => {
    expect(
      checkBallotRules(
        ranked,
        filled([
          [1, 0],
          [1, 1],
        ]),
      ),
    ).toEqual(['rank_conflict']);
  });

  it('flags one rank in two rows', () => {
    expect(
      checkBallotRules(
        ranked,
        filled([
          [0, 1],
          [3, 1],
        ]),
      ),
    ).toEqual(['rank_conflict']);
  });

  it('flags choices that cost more than the voter budget', () => {
    const snapshot = { ...unranked, voterBudget: '$300,000' };

    expect(
      checkBallotRules(
        snapshot,
        filled([
          [0, 0],
          [3, 0],
        ]),
      ),
    ).toEqual([]);
    expect(
      checkBallotRules(
        snapshot,
        filled([
          [0, 0],
          [1, 0],
        ]),
      ),
    ).toEqual(['over_budget']);
  });

  it('counts a proposal without a cost as free', () => {
    const snapshot = { ...unranked, voterBudget: '$150,000' };

    expect(
      checkBallotRules(
        snapshot,
        filled([
          [0, 0],
          [2, 0],
        ]),
      ),
    ).toEqual([]);
  });

  it('leaves the budget to counting when an amount cannot be read', () => {
    const snapshot = { ...unranked, voterBudget: 'no limit' };

    expect(
      checkBallotRules(
        snapshot,
        filled([
          [0, 0],
          [1, 0],
        ]),
      ),
    ).toEqual([]);
  });
});

describe('parseFormattedAmount', () => {
  it.each([
    ['$1,000,000', 1_000_000],
    ['$1,250.50', 1250.5],
    ['1.250,50 €', 1250.5],
    ['€ 1.000', 1000],
    ['1 000 000 $', 1_000_000],
    ['CHF 1’000.25', 1000.25],
    ['١٥٠٬٠٠٠ US$', 150_000],
    ['٢٥٫٥ US$', 25.5],
    ['۱۲۳', 123],
    ['$0.5', 0.5],
  ])('reads %s as %d', (text, amount) => {
    expect(parseFormattedAmount(text)).toBe(amount);
  });

  it('reads text without digits as no amount', () => {
    expect(parseFormattedAmount('free')).toBeNull();
  });
});
