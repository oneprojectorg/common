import { Channels, listUnconvertedProposals } from '@op/common';
import { listUnconvertedProposalsInputSchema } from '@op/common/client';

import { unconvertedProposalsEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const listUnconvertedProposalsRouter = router({
  listUnconvertedProposals: networkAuthenticatedProcedure()
    .input(listUnconvertedProposalsInputSchema)
    .output(unconvertedProposalsEncoder)
    .query(async ({ ctx, input }) => {
      const result = await listUnconvertedProposals({
        ...input,
        user: ctx.user,
      });

      ctx.registerQueryChannels([Channels.projects()]);

      return unconvertedProposalsEncoder.parse(result);
    }),
});
