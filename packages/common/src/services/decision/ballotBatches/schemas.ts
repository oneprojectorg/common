import type { BallotBatchSnapshot } from '@op/db/schema';
import { z } from 'zod';

import { paginationInput } from '../../../utils/pagination';
import { SUPPORTED_LOCALES } from '../../translation/locales';
import { MAX_BALLOT_SHEETS_PER_BATCH } from './constants';

/** Why a decision cannot print a ballot now. */
export const BALLOT_PRINT_BLOCKERS = [
  /** The current phase takes no votes. */
  'not_voting_phase',
  /** The selection into the voting phase awaits an admin's confirmation. */
  'selection_unconfirmed',
  /** The phase does not rank its votes; the sheet is a ranked ballot. */
  'not_ranked',
  /** The phase sets no `voting.maxVotesPerMember`, so the sheet has no number of ranks. */
  'rank_limit_missing',
  /** The ballot, or the chosen category of it, has no proposals. */
  'no_proposals',
] as const;

export type BallotPrintBlocker = (typeof BALLOT_PRINT_BLOCKERS)[number];

const ballotSheetScopeSchema = z.object({
  processInstanceId: z.uuid(),
  /** The category the ballot is for. Absent: the ballot of the whole decision. */
  taxonomyTermId: z.uuid().optional(),
});

export const getBallotPrintOptionsInputSchema = z.object({
  processInstanceId: z.uuid(),
});

export const getBallotSheetPreviewInputSchema = ballotSheetScopeSchema;

export const createBallotBatchInputSchema = ballotSheetScopeSchema.extend({
  locale: z.enum(SUPPORTED_LOCALES),
  count: z.int().min(1).max(MAX_BALLOT_SHEETS_PER_BATCH),
});

export const listBallotBatchesInputSchema = z
  .object({ processInstanceId: z.uuid() })
  .extend(paginationInput('md').shape);

export const voidBallotBatchInputSchema = z.object({
  batchId: z.uuid(),
});

export type CreateBallotBatchInput = z.infer<
  typeof createBallotBatchInputSchema
>;

export interface BallotCategory {
  /** The taxonomy term to pass as `taxonomyTermId`. */
  id: string;
  name: string;
  /** Proposals on this category's ballot now; a category with none cannot print. */
  proposalCount: number;
}

export interface BallotPrintOptions {
  /** Null when a ballot can print now. */
  blocker: BallotPrintBlocker | null;
  /** Empty when the phase has one ballot for the whole decision. */
  categories: BallotCategory[];
  /** True when a print must name one of `categories`. */
  isCategoryRequired: boolean;
  /** The number the first sheet of the next batch gets. */
  nextSheetNumber: number;
  maxSheetCount: number;
  logoUrl: string | null;
  decisionUrl: string;
}

export interface BallotBatchSummary {
  id: string;
  processInstanceId: string;
  firstSheetNumber: number;
  lastSheetNumber: number;
  categoryName: string | null;
  locale: string;
  createdAt: string | null;
  voidedAt: string | null;
  printedByProfileId: string | null;
}

export interface CreatedBallotBatch {
  batch: BallotBatchSummary;
  snapshot: BallotBatchSnapshot;
  logoUrl: string | null;
  decisionUrl: string;
}
