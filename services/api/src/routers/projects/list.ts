import { Channels, listProjects } from '@op/common';
import { listProjectsInputSchema, paginated, total } from '@op/common/client';

import { listedProjectEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

const projectListEncoder = paginated(listedProjectEncoder).extend({ total });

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
