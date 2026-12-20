import { Channels, setProjectStatus } from '@op/common';
import { setProjectStatusInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { projectStatusEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackProjectStatusChanged } from '../../utils/analytics';

export const setProjectStatusRouter = router({
  setStatus: networkAuthenticatedProcedure()
    .input(setProjectStatusInputSchema)
    .output(projectStatusEncoder)
    .mutation(async ({ ctx, input }) => {
      const result = await setProjectStatus({ ...input, user: ctx.user });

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
            hasPost: input.postId !== undefined,
          }),
        );
      }

      return projectStatusEncoder.parse(result);
    }),
});
