import { externalBallotBatchSnapshotSchema } from '@op/types/externalBallotBatch';
import { z } from 'zod';

import { paginationInput } from '../../../utils/pagination';
import { SUPPORTED_LOCALES } from '../../translation/locales';
import { MAX_EXTERNAL_BALLOTS_PER_BATCH } from './constants';

/** Why a decision cannot issue an external ballot now. */
export const EXTERNAL_BALLOT_BLOCKERS = [
  /** The current phase takes no votes. */
  'not_voting_phase',
  /** The selection into the voting phase awaits an admin's confirmation. */
  'selection_unconfirmed',
  /** The phase does not rank its votes; the external ballot is a ranked ballot. */
  'not_ranked',
  /** The phase sets no `voting.maxVotesPerMember`, so the ballot has no number of ranks. */
  'rank_limit_missing',
  /** The ballot, or the chosen category of it, has no proposals. */
  'no_proposals',
] as const;

export type ExternalBallotBlocker = (typeof EXTERNAL_BALLOT_BLOCKERS)[number];

const externalBallotScopeSchema = z.object({
  processInstanceId: z.uuid(),
  /** The category the ballot is for. Absent: the ballot of the whole decision. */
  taxonomyTermId: z.uuid().optional(),
});

export const getExternalBallotOptionsInputSchema = z.object({
  processInstanceId: z.uuid(),
});

export const getExternalBallotPreviewInputSchema = externalBallotScopeSchema;

export const createExternalBallotBatchInputSchema =
  externalBallotScopeSchema.extend({
    locale: z.enum(SUPPORTED_LOCALES),
    count: z.int().min(1).max(MAX_EXTERNAL_BALLOTS_PER_BATCH),
  });

export const listExternalBallotBatchesInputSchema = z
  .object({ processInstanceId: z.uuid() })
  .extend(paginationInput('md').shape);

export const voidExternalBallotBatchInputSchema = z.object({
  batchId: z.uuid(),
});

export type CreateExternalBallotBatchInput = z.infer<
  typeof createExternalBallotBatchInputSchema
>;

export const externalBallotOptionsSchema = z.object({
  /** Null when a ballot can be issued now. */
  blocker: z.enum(EXTERNAL_BALLOT_BLOCKERS).nullable(),
  /** Empty when the phase has one ballot for the whole decision. */
  categories: z.array(
    z.object({
      /** The taxonomy term to pass as `taxonomyTermId`. */
      id: z.uuid(),
      name: z.string(),
      /** Proposals on this category's ballot now; a category with none cannot issue. */
      proposalCount: z.int().nonnegative(),
    }),
  ),
  /** True when an issue must name one of `categories`. */
  isCategoryRequired: z.boolean(),
  /** The number the first ballot of the next batch gets. */
  nextBallotNumber: z.int().positive(),
  maxBallotCount: z.int().positive(),
  logoUrl: z.string().nullable(),
  decisionUrl: z.string(),
});

export type ExternalBallotOptions = z.infer<typeof externalBallotOptionsSchema>;

/** A batch without the proposals it shows. */
export const externalBallotBatchSummarySchema = z.object({
  id: z.uuid(),
  processInstanceId: z.uuid(),
  firstBallotNumber: z.int(),
  lastBallotNumber: z.int(),
  categoryName: z.string().nullable(),
  locale: z.string(),
  createdAt: z.string().nullable(),
  voidedAt: z.string().nullable(),
  issuedByProfileId: z.uuid().nullable(),
});

export type ExternalBallotBatchSummary = z.infer<
  typeof externalBallotBatchSummarySchema
>;

export const createdExternalBallotBatchSchema = z.object({
  batch: externalBallotBatchSummarySchema,
  snapshot: externalBallotBatchSnapshotSchema,
  logoUrl: z.string().nullable(),
  decisionUrl: z.string(),
});

export type CreatedExternalBallotBatch = z.infer<
  typeof createdExternalBallotBatchSchema
>;

export type BallotCategory = ExternalBallotOptions['categories'][number];
