import { z } from 'zod';

/**
 * What the ballots of one batch show. Shared because `@op/db` types the
 * stored snapshot with it and cannot depend on `@op/common`, which builds it.
 */
export const externalBallotBatchSnapshotSchema = z.object({
  /** The decision's name as issued. */
  decisionName: z.string(),
  /** The category's name as issued; null when the ballot is not per category. */
  categoryName: z.string().nullable(),
  /** How many ranks the ballot has. */
  rankCount: z.int().positive(),
  /** Points for each rank, first rank first; null when the phase defines none. */
  rankPoints: z.array(z.number()).nullable(),
  /** The budget the ballot states, formatted; null when it states none. */
  budget: z.string().nullable(),
  /** The proposals on the ballot, in order. */
  proposals: z.array(
    z.object({
      id: z.uuid(),
      shortCode: z.int(),
      title: z.string(),
      cost: z.string().nullable(),
    }),
  ),
});

export type ExternalBallotBatchSnapshot = z.infer<
  typeof externalBallotBatchSnapshotSchema
>;
