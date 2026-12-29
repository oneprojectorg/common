import { Channels, removeProjectStewards } from '@op/common';
import { projectStewardsInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { projectStewardsEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackProjectStewardsRemoved } from '../../utils/analytics';

export const removeProjectStewardsRouter = router({
  removeStewards: networkAuthenticatedProcedure()
    .input(projectStewardsInputSchema)
    .output(projectStewardsEncoder)
    .mutation(async ({ ctx, input }) => {
      const result = await removeProjectStewards({ ...input, user: ctx.user });

      ctx.registerMutationChannels([
        Channels.project(result.id),
        Channels.projects(),
      ]);

      waitUntil(
        trackProjectStewardsRemoved({
          ctx,
          projectId: result.id,
          profileId: result.profileId,
          stewardProfileIds: result.removedStewardProfileIds,
        }),
      );

      return projectStewardsEncoder.parse(result);
    }),
});
