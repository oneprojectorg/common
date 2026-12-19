import { getProjectProposalPrefill } from '@op/common';
import { projectProposalsInputSchema } from '@op/common/client';

import { projectProposalPrefillEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const getProjectProposalPrefillRouter = router({
  getProposalPrefill: networkAuthenticatedProcedure()
    .input(projectProposalsInputSchema)
    .output(projectProposalPrefillEncoder)
    .query(async ({ ctx, input }) => {
      const prefill = await getProjectProposalPrefill({
        data: input,
        user: ctx.user,
      });

      return projectProposalPrefillEncoder.parse(prefill);
    }),
});
