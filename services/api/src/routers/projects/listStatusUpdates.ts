import { Channels, listProjectStatusUpdates } from '@op/common';
import { listProjectStatusUpdatesInputSchema } from '@op/common/client';

import { projectUpdateStatusesEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const listProjectStatusUpdatesRouter = router({
  listStatusUpdates: networkAuthenticatedProcedure()
    .input(listProjectStatusUpdatesInputSchema)
    .output(projectUpdateStatusesEncoder)
    .query(async ({ ctx, input }) => {
      const result = await listProjectStatusUpdates({
        ...input,
        user: ctx.user,
      });

      ctx.registerQueryChannels([Channels.project(input.projectId)]);

      return projectUpdateStatusesEncoder.parse(result);
    }),
});
