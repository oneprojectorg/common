import { Channels, restoreProject } from '@op/common';
import { restoreProjectInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { projectStatusEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackProjectStatusChanged } from '../../utils/analytics';

export const restoreProjectRouter = router({
  restore: networkAuthenticatedProcedure()
    .input(restoreProjectInputSchema)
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
            status: result.statusId,
            previousStatus: result.previousStatusId,
            hasPost: false,
          }),
        );
      }

      return projectStatusEncoder.parse(result);
    }),
});
