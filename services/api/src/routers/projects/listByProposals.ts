import { Channels, listProjectsByProposals } from '@op/common';
import { listProjectsByProposalsInputSchema } from '@op/common/client';

import { proposalProjectsEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const listProjectsByProposalsRouter = router({
  listByProposals: networkAuthenticatedProcedure()
    .input(listProjectsByProposalsInputSchema)
    .output(proposalProjectsEncoder)
    .query(async ({ ctx, input }) => {
      const result = await listProjectsByProposals({
        data: input,
        user: ctx.user,
      });

      ctx.registerQueryChannels([
        Channels.projects(),
        Channels.decisionProposals(input.processInstanceId),
      ]);

      return proposalProjectsEncoder.parse(result);
    }),
});
