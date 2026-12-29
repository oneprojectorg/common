import { Channels, addProjectStewards } from '@op/common';
import { projectStewardsInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { projectStewardsEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackProjectStewardsAdded } from '../../utils/analytics';

export const addProjectStewardsRouter = router({
  addStewards: networkAuthenticatedProcedure()
    .input(projectStewardsInputSchema)
    .output(projectStewardsEncoder)
    .mutation(async ({ ctx, input }) => {
      const result = await addProjectStewards({ ...input, user: ctx.user });

      ctx.registerMutationChannels([
        Channels.project(result.id),
        Channels.projects(),
      ]);

      if (result.addedStewardProfileIds.length > 0) {
        waitUntil(
          trackProjectStewardsAdded({
            ctx,
            projectId: result.id,
            profileId: result.profileId,
            stewardProfileIds: result.addedStewardProfileIds,
            pendingCount: result.pendingStewardProfileIds.length,
          }),
        );
      }

      return projectStewardsEncoder.parse(result);
    }),
});
