import { Channels, updateProject } from '@op/common';
import { updateProjectInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { projectEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackProjectUpdated } from '../../utils/analytics';

export const updateProjectRouter = router({
  update: networkAuthenticatedProcedure()
    .input(updateProjectInputSchema)
    .output(projectEncoder)
    .mutation(async ({ ctx, input }) => {
      const project = await updateProject({ data: input, user: ctx.user });

      ctx.registerMutationChannels([
        Channels.project(project.id),
        Channels.projects(),
      ]);

      waitUntil(trackProjectUpdated({ ctx, project }));

      return projectEncoder.parse(project);
    }),
});
