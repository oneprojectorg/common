import { exportProposals } from '@op/common';
import {
  proposalExportIncludeReviewsSchema,
  proposalExportFieldKeysSchema,
  proposalExportIncludeSourcesSchema,
  proposalExportReviewFieldsSchema,
} from '@op/common/client';
import { proposalExportScopeSchema } from '@op/core/decisions';
import { z } from 'zod';

import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

// No list filters: `scope` alone sets what an export covers, not whatever the
// requester happened to have on screen.
const exportInputSchema = z.object({
  processInstanceId: z.string().uuid(),
  scope: proposalExportScopeSchema,
  format: z.enum(['csv']).default('csv'),
  reviewFields: proposalExportReviewFieldsSchema,
  includeReviews: proposalExportIncludeReviewsSchema,
  includeSources: proposalExportIncludeSourcesSchema,
  proposalFields: proposalExportFieldKeysSchema,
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
          scope: input.scope,
          format: input.format,
          reviewFields: input.reviewFields,
          includeReviews: input.includeReviews,
          includeSources: input.includeSources,
          proposalFields: input.proposalFields,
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
