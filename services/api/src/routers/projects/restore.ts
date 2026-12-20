import { Channels, restoreProject } from '@op/common';
import { projectRefInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { projectStatusEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackProjectStatusChanged } from '../../utils/analytics';

export const restoreProjectRouter = router({
  restore: networkAuthenticatedProcedure()
    .input(projectRefInputSchema)
    .output(projectStatusEncoder)
    .mutation(async ({ ctx, input }) => {
      const result = await restoreProject({ ...input, user: ctx.user });

      if (result.isChanged) {
        ctx.registerMutationChannels([
          Channels.project(result.id),
          Channels.projects(),
        ]);

        waitUntil(
          trackProjectStatusChanged({
            ctx,
            projectId: result.id,
            profileId: result.profileId,
            status: result.status.id,
            previousStatus: result.previousStatus.id,
            hasPost: false,
          }),
        );
      }

      return projectStatusEncoder.parse(result);
    }),
});
