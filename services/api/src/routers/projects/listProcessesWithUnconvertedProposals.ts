import { Channels, listProcessesWithUnconvertedProposals } from '@op/common';
import { listProcessesWithUnconvertedProposalsInputSchema } from '@op/common/client';

import { processesWithUnconvertedProposalsEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const listProcessesWithUnconvertedProposalsRouter = router({
  listProcessesWithUnconvertedProposals: networkAuthenticatedProcedure()
    .input(listProcessesWithUnconvertedProposalsInputSchema)
    .output(processesWithUnconvertedProposalsEncoder)
    .query(async ({ ctx, input }) => {
      const result = await listProcessesWithUnconvertedProposals({
        ...input,
        user: ctx.user,
      });

      ctx.registerQueryChannels([Channels.projects()]);

      return processesWithUnconvertedProposalsEncoder.parse(result);
    }),
});
