import { Channels, listProjectFollowers } from '@op/common';
import { listProjectFollowersInputSchema } from '@op/common/client';

import { projectFollowersEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const listProjectFollowersRouter = router({
  listFollowers: networkAuthenticatedProcedure()
    .input(listProjectFollowersInputSchema)
    .output(projectFollowersEncoder)
    .query(async ({ ctx, input }) => {
      const result = await listProjectFollowers({ ...input, user: ctx.user });

      ctx.registerQueryChannels([Channels.project(input.projectId)]);

      return projectFollowersEncoder.parse(result);
    }),
});
