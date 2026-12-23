import { externalBallotBatchSnapshotSchema } from '@op/types/externalBallotBatch';
import { z } from 'zod';

import { paginationInput } from '../../../utils/pagination';
import { SUPPORTED_LOCALES } from '../../translation/locales';
import { MAX_EXTERNAL_BALLOTS_PER_BATCH } from './constants';

/** Why a decision cannot issue an external ballot now. */
export const EXTERNAL_BALLOT_BLOCKERS = [
  /** The decision is a draft, or it is completed or cancelled. */
  'not_published',
  /** The phase does not set `voting.externalBallots`. */
  'not_enabled',
  /** The selection into the phase awaits an admin's confirmation. */
  'selection_unconfirmed',
  /** The ballot, or the chosen category of it, has no proposals. */
  'no_proposals',
] as const;

export type ExternalBallotBlocker = (typeof EXTERNAL_BALLOT_BLOCKERS)[number];

export const getExternalBallotOptionsInputSchema = z.object({
  processInstanceId: z.uuid(),
});

const externalBallotScopeSchema = getExternalBallotOptionsInputSchema.extend({
  /** The category the ballot is for. Absent: the ballot of the whole decision. */
  taxonomyTermId: z.uuid().optional(),
});

export const getExternalBallotPreviewInputSchema = externalBallotScopeSchema;

export const createExternalBallotBatchInputSchema =
  externalBallotScopeSchema.extend({
    locale: z.enum(SUPPORTED_LOCALES),
    count: z.int().min(1).max(MAX_EXTERNAL_BALLOTS_PER_BATCH),
  });

export const listExternalBallotBatchesInputSchema =
  getExternalBallotOptionsInputSchema.extend(paginationInput('md').shape);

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
  issuedByProfileId: z.uuid().nullable(),
});

export type ExternalBallotBatchSummary = z.infer<
  typeof externalBallotBatchSummarySchema
>;

/** A batch in the decision's list, with how many of its sheets are counted. */
export const externalBallotBatchListItemSchema =
  externalBallotBatchSummarySchema.extend({ countedCount: z.int() });

export type ExternalBallotBatchListItem = z.infer<
  typeof externalBallotBatchListItemSchema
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
