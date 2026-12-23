import type {
  ExternalBallotBatchSnapshot,
  ExternalBallotReading,
} from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import {
  deriveExternalBallotScanStatus,
  getBallotSelection,
  getEffectiveChoices,
} from './scanStatus';

const PROPOSAL_A = '00000000-0000-4000-8000-00000000000a';
const PROPOSAL_B = '00000000-0000-4000-8000-00000000000b';
const PROPOSAL_C = '00000000-0000-4000-8000-00000000000c';

const snapshot: ExternalBallotBatchSnapshot = {
  decisionName: 'Budget 2027',
  categoryName: null,
  isRanked: true,
  rankCount: 2,
  rankPoints: [2, 1],
  budget: null,
  voterBudget: null,
  proposals: [PROPOSAL_A, PROPOSAL_B, PROPOSAL_C].map((id, index) => ({
    id,
    shortCode: 101 + index,
    title: `Proposal ${index + 1}`,
    cost: null,
  })),
};

const batch = { taxonomyTermId: null, snapshot };

type Mark = ExternalBallotReading['marks'][number];

const mark = (
  proposalId: string,
  rankIndex: number,
  state: Mark['state'] = 'filled',
): Mark => ({
  proposalId,
  rowIndex: snapshot.proposals.findIndex(({ id }) => id === proposalId),
  rankIndex,
  fillRatio: state === 'filled' ? 0.8 : 0.3,
  state,
});

const reading = (
  marks: Mark[],
  overrides: Partial<ExternalBallotReading> = {},
): ExternalBallotReading => ({
  version: 1,
  orientation: 0,
  qr: { decoded: true, url: 'https://example.org/d', matchesDecision: true },
  sheetNumber: { value: 127, digits: [] },
  homography: { found: true, quality: 0.9 },
  marks,
  issues: [],
  ...overrides,
});

const derive = (
  input: Partial<Parameters<typeof deriveExternalBallotScanStatus>[0]>,
) =>
  deriveExternalBallotScanStatus({
    reading: reading([mark(PROPOSAL_B, 0), mark(PROPOSAL_A, 1)]),
    review: null,
    ballotNumber: 127,
    batch,
    isNumberCounted: false,
    ...input,
  });

describe('getEffectiveChoices', () => {
  it('takes the filled circles of the reading, ranked by column', () => {
    expect(
      getEffectiveChoices({
        reading: reading([
          mark(PROPOSAL_B, 0),
          mark(PROPOSAL_A, 1),
          mark(PROPOSAL_C, 0, 'empty'),
        ]),
        review: null,
        isRanked: true,
      }),
    ).toEqual([
      { proposalId: PROPOSAL_B, rank: 1 },
      { proposalId: PROPOSAL_A, rank: 2 },
    ]);
  });

  it("takes the admin's choices over the reading", () => {
    const choices = [{ proposalId: PROPOSAL_C, rank: null }];

    expect(
      getEffectiveChoices({
        reading: reading([mark(PROPOSAL_B, 0)]),
        review: { choices },
        isRanked: false,
      }),
    ).toEqual(choices);
  });
});

describe('getBallotSelection', () => {
  it('orders a ranked ballot by rank and closes a skipped rank', () => {
    expect(
      getBallotSelection({
        choices: [
          { proposalId: PROPOSAL_A, rank: 2 },
          { proposalId: PROPOSAL_C, rank: 1 },
        ],
        snapshot,
      }),
    ).toEqual({ selectedProposalIds: [PROPOSAL_C, PROPOSAL_A], problems: [] });
  });

  it.each([
    ['a blank ballot', []],
    [
      'a rank used twice',
      [
        { proposalId: PROPOSAL_A, rank: 1 },
        { proposalId: PROPOSAL_B, rank: 1 },
      ],
    ],
    ['a rank past the last column', [{ proposalId: PROPOSAL_A, rank: 3 }]],
    [
      'one proposal in two columns',
      [
        { proposalId: PROPOSAL_A, rank: 1 },
        { proposalId: PROPOSAL_A, rank: 2 },
      ],
    ],
    [
      'a proposal the batch did not print',
      [{ proposalId: '00000000-0000-4000-8000-0000000000ff', rank: 1 }],
    ],
  ])('finds a problem with %s', (_, choices) => {
    expect(
      getBallotSelection({ choices, snapshot }).problems.length,
    ).toBeGreaterThan(0);
  });
});

describe('deriveExternalBallotScanStatus', () => {
  it('is ready when the number has a batch and the circles read cleanly', () => {
    expect(derive({})).toBe('ready');
  });

  it('is a duplicate when another scan with the number is counted, whatever else', () => {
    expect(derive({ isNumberCounted: true, batch: null })).toBe('duplicate');
  });

  it.each<
    [string, Partial<Parameters<typeof deriveExternalBallotScanStatus>[0]>]
  >([
    ['the number is unread', { ballotNumber: null }],
    ['no batch holds the number', { batch: null }],
    ['nothing was read', { reading: null }],
    [
      'the reader reported an issue',
      { reading: reading([mark(PROPOSAL_A, 0)], { issues: ['low_quality'] }) },
    ],
    [
      'a circle is ambiguous',
      {
        reading: reading([
          mark(PROPOSAL_A, 0),
          mark(PROPOSAL_B, 1, 'ambiguous'),
        ]),
      },
    ],
    [
      'the code links to another decision',
      {
        reading: reading([mark(PROPOSAL_A, 0)], {
          qr: {
            decoded: true,
            url: 'https://example.org/x',
            matchesDecision: false,
          },
        }),
      },
    ],
    [
      'two circles are filled in one column',
      { reading: reading([mark(PROPOSAL_A, 0), mark(PROPOSAL_B, 0)]) },
    ],
    ['the sheet is blank', { reading: reading([]) }],
    [
      'the review names another category',
      {
        review: {
          taxonomyTermId: '00000000-0000-4000-8000-0000000000dd',
          choices: [{ proposalId: PROPOSAL_A, rank: 1 }],
        },
      },
    ],
  ])('needs review when %s', (_, input) => {
    expect(derive(input)).toBe('needs_review');
  });

  it("is ready when the admin's choices replace a reading with issues", () => {
    expect(
      derive({
        reading: reading([mark(PROPOSAL_A, 0, 'ambiguous')], {
          issues: ['ambiguous_mark'],
        }),
        review: { choices: [{ proposalId: PROPOSAL_A, rank: 1 }] },
      }),
    ).toBe('ready');
  });

  it('needs review when a review corrects only the number of a reading with issues', () => {
    expect(
      derive({
        reading: reading([mark(PROPOSAL_A, 0)], { issues: ['number_unread'] }),
        review: { sheetNumber: 127 },
      }),
    ).toBe('needs_review');
  });
});
