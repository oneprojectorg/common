import { Channels, acceptProjectStewardships } from '@op/common';
import { projectStewardsInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { projectStewardsEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackProjectStewardshipsAccepted } from '../../utils/analytics';

export const acceptProjectStewardshipsRouter = router({
  acceptStewardships: networkAuthenticatedProcedure()
    .input(projectStewardsInputSchema)
    .output(projectStewardsEncoder)
    .mutation(async ({ ctx, input }) => {
      const result = await acceptProjectStewardships({
        ...input,
        user: ctx.user,
      });

      ctx.registerMutationChannels([
        Channels.project(result.id),
        Channels.projects(),
      ]);

      if (result.acceptedStewardProfileIds.length > 0) {
        waitUntil(
          trackProjectStewardshipsAccepted({
            ctx,
            projectId: result.id,
            profileId: result.profileId,
            stewardProfileIds: result.acceptedStewardProfileIds,
          }),
        );
      }

      return projectStewardsEncoder.parse(result);
    }),
});
