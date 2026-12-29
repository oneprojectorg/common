import { Channels, listProjectStewards } from '@op/common';
import { listProjectStewardsInputSchema, paginated } from '@op/common/client';

import { projectStewardProfileEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

const projectStewardProfilesEncoder = paginated(projectStewardProfileEncoder);

export const listProjectStewardsRouter = router({
  listStewards: networkAuthenticatedProcedure()
    .input(listProjectStewardsInputSchema)
    .output(projectStewardProfilesEncoder)
    .query(async ({ ctx, input }) => {
      const result = await listProjectStewards({ ...input, user: ctx.user });

      ctx.registerQueryChannels([Channels.projects()]);

      return projectStewardProfilesEncoder.parse(result);
    }),
});
