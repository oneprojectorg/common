import { Channels, getProjectStatusCounts } from '@op/common';
import { getProjectStatusCountsInputSchema } from '@op/common/client';

import { projectStatusCountsEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const getProjectStatusCountsRouter = router({
  getStatusCounts: networkAuthenticatedProcedure()
    .input(getProjectStatusCountsInputSchema)
    .output(projectStatusCountsEncoder)
    .query(async ({ ctx, input }) => {
      const result = await getProjectStatusCounts({ ...input, user: ctx.user });

      ctx.registerQueryChannels([Channels.projects()]);

      return projectStatusCountsEncoder.parse(result);
    }),
});
