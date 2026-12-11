import { amountUnitSchema } from '@op/types/amountUnit';
import { z } from 'zod';

/** One proposal as the selection pipeline counted it, selected or not. */
export const selectionCountRowSchema = z.object({
  proposalId: z.string(),
  /** 1-based place in the pipeline's order. */
  position: z.number(),
  rankPoints: z.number().nullable(),
  /** Voters who put the proposal on their ballot. */
  voteCount: z.number(),
  /** Voters who ranked it first. */
  firstRankCount: z.number(),
  /** Absent, like `budgetAvailable`, when no budget block ran. */
  cost: z.number().optional(),
  /** Budget left when the walk reached the proposal. */
  budgetAvailable: z.number().optional(),
  /**
   * What `cost` and `budgetAvailable` are in: a currency, or a custom unit
   * such as points. Absent when the walk priced no proposal, and on counts
   * stored before the unit was kept.
   */
  unit: amountUnitSchema.optional(),
  isSelected: z.boolean(),
});

/**
 * What a transition's selection pipeline counted for every proposal it walked.
 * Kept on the transition, so the selection screen can show the count, and the
 * proposals a budget skipped next to the ones it took.
 */
export const selectionCountSchema = z.object({
  rows: z.array(selectionCountRowSchema),
});

export type SelectionCountRow = z.infer<typeof selectionCountRowSchema>;
export type SelectionCount = z.infer<typeof selectionCountSchema>;

/** How the admin's candidate list is ordered; `funding` follows the count. */
export const selectionSortOrderSchema = z.enum([
  'funding',
  'votes',
  'newest',
  'oldest',
]);

export type SelectionSortOrder = z.infer<typeof selectionSortOrderSchema>;
