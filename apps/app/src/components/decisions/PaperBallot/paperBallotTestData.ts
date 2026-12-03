import type {
  BallotBatchSnapshotEncoded,
  BallotBatchSummary,
  BallotPrintOptions,
} from '@op/api/encoders';

export const PROCESS_INSTANCE_ID = '7c0e1a52-63b5-4b8e-9a3e-1f0d5a6b7c81';
export const DISTRICT_5_ID = '2b1f6c1e-8d3a-4f55-9c0b-5e7a9d2c4f10';
export const DISTRICT_6_ID = '9a4d2e7b-1c6f-4a83-b5d0-3f8e6c1a2b47';

export const printOptions: BallotPrintOptions = {
  blocker: null,
  categories: [
    { id: DISTRICT_5_ID, name: 'District 5', proposalCount: 12 },
    { id: DISTRICT_6_ID, name: 'District 6', proposalCount: 3 },
  ],
  isCategoryRequired: true,
  nextSheetNumber: 201,
  maxSheetCount: 500,
  logoUrl: null,
  decisionUrl: 'https://common.example/en/decisions/our-voice',
};

export const snapshot: BallotBatchSnapshotEncoded = {
  decisionName: 'Our Voice, Our Choice',
  categoryName: 'District 5',
  rankCount: 2,
  rankPoints: [2, 1],
  budget: '$1,000,000',
  proposals: [
    {
      id: '5d8c3b2a-7e1f-4c69-8a0d-2b4e6f8a1c35',
      shortCode: 1,
      title: 'Plant 500 street trees',
      cost: '$95,000',
    },
  ],
};

export const printedBatch: BallotBatchSummary = {
  id: 'e3a1c5d7-2b4f-4e68-9d0a-6c8b1f3e5a72',
  processInstanceId: PROCESS_INSTANCE_ID,
  firstSheetNumber: 1,
  lastSheetNumber: 200,
  categoryName: 'District 5',
  locale: 'en',
  createdAt: '2026-11-03T15:00:00.000Z',
  voidedAt: null,
  printedByProfileId: null,
};
