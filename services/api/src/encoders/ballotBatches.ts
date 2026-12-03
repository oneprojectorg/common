import { BALLOT_PRINT_BLOCKERS } from '@op/common/client';
import { type BallotBatchSnapshot, decisionBallotBatches } from '@op/db/schema';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';

export const ballotBatchSnapshotEncoder = z.object({
  decisionName: z.string(),
  categoryName: z.string().nullable(),
  rankCount: z.int().positive(),
  rankPoints: z.array(z.number()).nullable(),
  budget: z.string().nullable(),
  proposals: z.array(
    z.object({
      id: z.uuid(),
      shortCode: z.int(),
      title: z.string(),
      cost: z.string().nullable(),
    }),
  ),
}) satisfies z.ZodType<BallotBatchSnapshot>;

export type BallotBatchSnapshotEncoded = z.infer<
  typeof ballotBatchSnapshotEncoder
>;

/** A batch without the proposals it printed. */
export const ballotBatchSummaryEncoder = createSelectSchema(
  decisionBallotBatches,
)
  .pick({
    id: true,
    processInstanceId: true,
    firstSheetNumber: true,
    lastSheetNumber: true,
    locale: true,
    createdAt: true,
    printedByProfileId: true,
  })
  .extend({
    categoryName: z.string().nullable(),
    voidedAt: z.string().nullable(),
  });

export type BallotBatchSummary = z.infer<typeof ballotBatchSummaryEncoder>;

export const ballotPrintOptionsEncoder = z.object({
  blocker: z.enum(BALLOT_PRINT_BLOCKERS).nullable(),
  categories: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      proposalCount: z.int().nonnegative(),
    }),
  ),
  isCategoryRequired: z.boolean(),
  nextSheetNumber: z.int().positive(),
  maxSheetCount: z.int().positive(),
  logoUrl: z.string().nullable(),
  decisionUrl: z.string(),
});

export type BallotPrintOptions = z.infer<typeof ballotPrintOptionsEncoder>;

export const createdBallotBatchEncoder = z.object({
  batch: ballotBatchSummaryEncoder,
  snapshot: ballotBatchSnapshotEncoder,
  logoUrl: z.string().nullable(),
  decisionUrl: z.string(),
});

export type CreatedBallotBatch = z.infer<typeof createdBallotBatchEncoder>;
