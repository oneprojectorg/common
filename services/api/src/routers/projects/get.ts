import { Channels, getProject } from '@op/common';
import { getProjectInputSchema } from '@op/common/client';

import { projectWithAccessEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const getProjectRouter = router({
  get: networkAuthenticatedProcedure()
    .input(getProjectInputSchema)
    .output(projectWithAccessEncoder)
    .query(async ({ ctx, input }) => {
      const project = await getProject({ slug: input.slug, user: ctx.user });

      ctx.registerQueryChannels([Channels.project(project.id)]);

      return projectWithAccessEncoder.parse(project);
    }),
});
