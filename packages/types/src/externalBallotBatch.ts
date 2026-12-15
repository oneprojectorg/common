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
  /** True when the voter ranks the proposals; false when the voter only marks them. */
  isRanked: z.boolean(),
  /** The most proposals one voter marks. A ranked ballot has this many ranks. */
  rankCount: z.int().positive(),
  /** Points for each rank, first rank first; null when the ballot is not ranked or the phase defines none. */
  rankPoints: z.array(z.number()).nullable(),
  /** The budget the ballot states, formatted; null when it states none. */
  budget: z.string().nullable(),
  /** The most one voter's choices may cost in total, formatted; null when the phase sets no such limit. */
  voterBudget: z.string().nullable(),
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
