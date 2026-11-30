import { Channels, listSelectionCandidates } from '@op/common';
import {
  list,
  proposalSchema,
  selectionCountRowSchema,
  selectionSortOrderSchema,
} from '@op/common/client';
import { z } from 'zod';

import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

const listSelectionCandidatesInputSchema = z.object({
  processInstanceId: z.uuid(),
  categoryId: z.uuid().optional(),
  sortOrder: selectionSortOrderSchema.optional(),
});

const listSelectionCandidatesOutputSchema = list(proposalSchema).extend({
  totalCandidates: z.number().int().nonnegative(),
  pipelinePickIds: z.array(z.string()),
  pipelineOutcomes: z.record(
    z.string(),
    z.object({
      position: z.number().nullable(),
      rankPoints: z.number().nullable(),
    }),
  ),
});

export const listSelectionCandidatesRouter = router({
  listSelectionCandidates: networkAuthenticatedProcedure()
    .input(listSelectionCandidatesInputSchema)
    .output(listSelectionCandidatesOutputSchema)
    .query(async ({ ctx, input }) => {
      ctx.registerQueryChannels([
        Channels.decisionInstance(input.processInstanceId),
        Channels.decisionProposals(input.processInstanceId),
      ]);

      return listSelectionCandidates({
        processInstanceId: input.processInstanceId,
        categoryId: input.categoryId,
        sortOrder: input.sortOrder,
        user: ctx.user,
      });
    }),
});
