import type { ExternalBallotBatchSnapshot } from '@op/types/externalBallotBatch';
import type { BallotSheetDirection } from '@op/types/externalBallotSheet';

import type { BallotReaderIssue } from '../src/types';

/**
 * The sheets, ballots and captures the fixtures hold. The generator renders
 * them (`pnpm fixtures`) and the tests read them back, so both share this file.
 */

export const DECISION_URL = 'https://common.example/decisions/our-voice';
const OTHER_DECISION_URL = 'https://common.example/decisions/another-vote';

/** How a filled sheet was captured. */
export type FixtureCapture =
  /** A flatbed scan at 300 dpi. */
  | 'scan300'
  /** A flatbed scan at 150 dpi. */
  | 'scan150'
  /** A 150 dpi scan of a sheet put down 2.5° crooked. */
  | 'rotated'
  /** A 150 dpi scan, out of focus. */
  | 'blurred'
  /** A 150 dpi scan of a sheet put in upside down. */
  | 'upsideDown'
  /** A phone photo: downscaled, in perspective, turned, shaded and soft, on a desk. */
  | 'phone';

export interface FixtureSheet {
  locale: 'en' | 'ar';
  direction: BallotSheetDirection;
  /** The URL the sheet's QR code holds. */
  decisionUrl: string;
  /** Sheet numbers the sheet's batch holds. */
  firstNumber: number;
  lastNumber: number;
  snapshot: ExternalBallotBatchSnapshot;
}

export interface FixtureCell {
  row: number;
  rank: number;
}

export interface FixtureBallot {
  name: string;
  sheet: keyof typeof FIXTURE_SHEETS;
  sheetNumber: number;
  /** Circles filled with a dark pen. */
  fills: FixtureCell[];
  /** Circles crossed with a dark pen: neither filled nor empty. */
  crosses?: FixtureCell[];
  /** Circles crossed with a light pencil: empty to the strict measure, marked to the loose one. */
  pencilCrosses?: FixtureCell[];
  captures: FixtureCapture[];
  /** The issues every capture must report, in any order. */
  issues: BallotReaderIssue[];
}

const proposals = (
  titles: [string, string | null][],
): ExternalBallotBatchSnapshot['proposals'] =>
  titles.map(([title, cost], index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    shortCode: 100 + index,
    title,
    cost,
  }));

const ENGLISH_PROPOSALS: [string, string | null][] = [
  ['Improve bike lane safety signage', '$150,000'],
  ['Enhance pedestrian crosswalk visibility', '$200,000'],
  ['Install solar panels on city hall roof', '$350,000'],
  ['Renovate community center gym', '$395,000'],
  ['Create a community garden downtown', '$45,000'],
  ['Expand public library hours', '$25,000'],
  ['Launch youth coding workshops', '$35,000'],
  ['Develop mobile app for city services', '$70,000'],
  ['Upgrade playground at Riverside Park', '$120,000'],
  ['Plant 500 street trees', '$95,000'],
];

const unrankedSnapshot: ExternalBallotBatchSnapshot = {
  decisionName: 'Our Voice, Our Choice',
  categoryName: 'District 5',
  isRanked: false,
  rankCount: 3,
  rankPoints: null,
  budget: '$1,000,000',
  voterBudget: null,
  proposals: proposals(ENGLISH_PROPOSALS.slice(0, 5)),
};

export const FIXTURE_SHEETS = {
  unranked: {
    locale: 'en',
    direction: 'ltr',
    decisionUrl: DECISION_URL,
    firstNumber: 101,
    lastNumber: 200,
    snapshot: unrankedSnapshot,
  },
  otherDecision: {
    locale: 'en',
    direction: 'ltr',
    decisionUrl: OTHER_DECISION_URL,
    firstNumber: 101,
    lastNumber: 200,
    snapshot: unrankedSnapshot,
  },
  voterBudget: {
    locale: 'en',
    direction: 'ltr',
    decisionUrl: DECISION_URL,
    firstNumber: 301,
    lastNumber: 400,
    snapshot: { ...unrankedSnapshot, voterBudget: '$300,000' },
  },
  ranked3: {
    locale: 'en',
    direction: 'ltr',
    decisionUrl: DECISION_URL,
    firstNumber: 4501,
    lastNumber: 4600,
    snapshot: {
      decisionName: 'Our Voice, Our Choice',
      categoryName: null,
      isRanked: true,
      rankCount: 3,
      rankPoints: [3, 2, 1],
      budget: '$1,000,000',
      voterBudget: null,
      proposals: proposals(ENGLISH_PROPOSALS.slice(0, 6)),
    },
  },
  ranked8: {
    locale: 'en',
    direction: 'ltr',
    decisionUrl: DECISION_URL,
    firstNumber: 20401,
    lastNumber: 20600,
    snapshot: {
      decisionName: 'Our Voice, Our Choice',
      categoryName: 'District 6',
      isRanked: true,
      rankCount: 8,
      rankPoints: [8, 7, 6, 5, 4, 3, 2, 1],
      budget: null,
      voterBudget: null,
      proposals: proposals(ENGLISH_PROPOSALS),
    },
  },
  arabic: {
    locale: 'ar',
    direction: 'rtl',
    decisionUrl: DECISION_URL,
    firstNumber: 901,
    lastNumber: 1000,
    snapshot: {
      decisionName: 'صوتنا، اختيارنا',
      categoryName: 'الحي الخامس',
      isRanked: false,
      rankCount: 2,
      rankPoints: null,
      budget: '١٬٠٠٠٬٠٠٠ US$',
      voterBudget: '٤٠٠٬٠٠٠ US$',
      proposals: proposals([
        ['تحسين لافتات سلامة ممرات الدراجات', '١٥٠٬٠٠٠ US$'],
        ['تحسين وضوح ممرات المشاة', '٢٠٠٬٠٠٠ US$'],
        ['تركيب ألواح شمسية على سطح البلدية', '٣٥٠٬٠٠٠ US$'],
        ['زراعة ٥٠٠ شجرة في الشوارع', '٩٥٬٠٠٠ US$'],
      ]),
    },
  },
} satisfies Record<string, FixtureSheet>;

export const FIXTURE_BALLOTS: FixtureBallot[] = [
  {
    name: 'unranked',
    sheet: 'unranked',
    sheetNumber: 127,
    fills: [
      { row: 0, rank: 0 },
      { row: 3, rank: 0 },
    ],
    captures: [
      'scan300',
      'scan150',
      'rotated',
      'blurred',
      'upsideDown',
      'phone',
    ],
    issues: [],
  },
  {
    name: 'unranked-too-many',
    sheet: 'unranked',
    sheetNumber: 128,
    fills: [0, 1, 2, 4].map((row) => ({ row, rank: 0 })),
    captures: ['scan150'],
    issues: ['too_many_choices'],
  },
  {
    name: 'unranked-crossed',
    sheet: 'unranked',
    sheetNumber: 129,
    fills: [{ row: 1, rank: 0 }],
    crosses: [{ row: 2, rank: 0 }],
    pencilCrosses: [{ row: 3, rank: 0 }],
    captures: ['scan150'],
    issues: ['ambiguous_mark', 'stray_mark'],
  },
  {
    name: 'other-decision',
    sheet: 'otherDecision',
    sheetNumber: 130,
    fills: [{ row: 0, rank: 0 }],
    captures: ['scan150'],
    issues: ['wrong_decision'],
  },
  {
    name: 'voter-budget',
    sheet: 'voterBudget',
    sheetNumber: 310,
    fills: [
      { row: 0, rank: 0 },
      { row: 4, rank: 0 },
    ],
    captures: ['scan150'],
    issues: [],
  },
  {
    name: 'voter-budget-over',
    sheet: 'voterBudget',
    sheetNumber: 311,
    fills: [
      { row: 1, rank: 0 },
      { row: 2, rank: 0 },
    ],
    captures: ['scan150'],
    issues: ['over_budget'],
  },
  {
    name: 'ranked-3',
    sheet: 'ranked3',
    sheetNumber: 4521,
    fills: [
      { row: 2, rank: 0 },
      { row: 0, rank: 1 },
      { row: 5, rank: 2 },
    ],
    captures: ['scan150', 'phone'],
    issues: [],
  },
  {
    name: 'ranked-3-conflict',
    sheet: 'ranked3',
    sheetNumber: 4522,
    fills: [
      { row: 1, rank: 0 },
      { row: 1, rank: 1 },
      { row: 3, rank: 1 },
    ],
    captures: ['scan150'],
    issues: ['rank_conflict'],
  },
  {
    name: 'ranked-8',
    sheet: 'ranked8',
    sheetNumber: 20481,
    fills: [9, 2, 4, 0, 7, 1, 8, 3].map((row, rank) => ({ row, rank })),
    captures: ['scan150', 'blurred'],
    issues: [],
  },
  {
    name: 'arabic',
    sheet: 'arabic',
    sheetNumber: 903,
    fills: [
      { row: 0, rank: 0 },
      { row: 3, rank: 0 },
    ],
    captures: ['scan150', 'upsideDown', 'phone'],
    issues: [],
  },
  {
    name: 'arabic-over-budget',
    sheet: 'arabic',
    sheetNumber: 904,
    fills: [
      { row: 1, rank: 0 },
      { row: 2, rank: 0 },
    ],
    captures: ['scan150'],
    issues: ['over_budget'],
  },
];

export const getFixtureFileName = (
  ballot: FixtureBallot,
  capture: FixtureCapture,
): string => `${ballot.name}.${capture}.png`;
