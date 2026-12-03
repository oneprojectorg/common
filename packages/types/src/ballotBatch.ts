import { z } from 'zod';

/**
 * What the sheets of one print batch show. Shared because `@op/db` types the
 * stored snapshot with it and cannot depend on `@op/common`, which builds it.
 */
export const ballotBatchSnapshotSchema = z.object({
  /** The decision's name as printed. */
  decisionName: z.string(),
  /** The category's name as printed; null when the ballot is not per category. */
  categoryName: z.string().nullable(),
  /** How many rank columns the sheet has. */
  rankCount: z.int().positive(),
  /** Points for each rank, first rank first; null when the phase defines none. */
  rankPoints: z.array(z.number()).nullable(),
  /** The budget the sheet states, formatted; null when it states none. */
  budget: z.string().nullable(),
  /** The rows of the sheet, in printed order. */
  proposals: z.array(
    z.object({
      id: z.uuid(),
      shortCode: z.int(),
      title: z.string(),
      cost: z.string().nullable(),
    }),
  ),
});

export type BallotBatchSnapshot = z.infer<typeof ballotBatchSnapshotSchema>;
