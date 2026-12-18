import { Channels, listProjects } from '@op/common';
import { listProjectsInputSchema, paginated } from '@op/common/client';

import { projectEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

const projectListEncoder = paginated(projectEncoder);

export const listProjectsRouter = router({
  list: networkAuthenticatedProcedure()
    .input(listProjectsInputSchema)
    .output(projectListEncoder)
    .query(async ({ ctx, input }) => {
      const result = await listProjects({ ...input, user: ctx.user });

      ctx.registerQueryChannels([Channels.projects()]);

      return projectListEncoder.parse(result);
    }),
});
