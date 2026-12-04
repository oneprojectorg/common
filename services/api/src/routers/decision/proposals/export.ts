import { exportProposals } from '@op/common';
import {
  proposalExportIncludeReviewsSchema,
  proposalExportFieldKeysSchema,
  proposalExportIncludeSourcesSchema,
  proposalExportProposalIdsSchema,
  proposalExportReviewFieldsSchema,
} from '@op/common/client';
import { z } from 'zod';

import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

// No filters: what an export covers is fixed by the job — every non-draft
// proposal in the instance's current phase — rather than by whatever the
// requester happened to have on screen. `proposalIds` only narrows that set.
const exportInputSchema = z.object({
  processInstanceId: z.string().uuid(),
  format: z.enum(['csv']).default('csv'),
  reviewFields: proposalExportReviewFieldsSchema,
  includeReviews: proposalExportIncludeReviewsSchema,
  includeSources: proposalExportIncludeSourcesSchema,
  proposalFields: proposalExportFieldKeysSchema,
  proposalIds: proposalExportProposalIdsSchema,
});

const exportOutputSchema = z.object({
  exportId: z.string().uuid(),
});

export const exportProposalsRouter = router({
  export: networkAuthenticatedProcedure()
    .input(exportInputSchema)
    .output(exportOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const { user, logger } = ctx;

      const { exportId } = await exportProposals({
        input: {
          processInstanceId: input.processInstanceId,
          format: input.format,
          reviewFields: input.reviewFields,
          includeReviews: input.includeReviews,
          includeSources: input.includeSources,
          proposalFields: input.proposalFields,
          proposalIds: input.proposalIds,
        },
        user,
      });

      logger.info('Export job created', {
        exportId,
        userId: user.id,
        processInstanceId: input.processInstanceId,
        format: input.format,
      });

      return { exportId };
    }),
});
