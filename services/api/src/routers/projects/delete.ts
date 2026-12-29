import { Channels, deleteProject } from '@op/common';
import { projectRefInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { deletedProjectEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackProjectDeleted } from '../../utils/analytics';

export const deleteProjectRouter = router({
  delete: networkAuthenticatedProcedure()
    .input(projectRefInputSchema)
    .output(deletedProjectEncoder)
    .mutation(async ({ ctx, input }) => {
      const project = await deleteProject({
        projectId: input.projectId,
        user: ctx.user,
      });

      ctx.registerMutationChannels([
        Channels.project(project.id),
        Channels.projects(),
      ]);

      waitUntil(
        trackProjectDeleted({
          ctx,
          projectId: project.id,
          profileId: project.profileId,
        }),
      );

      return deletedProjectEncoder.parse({ id: project.id });
    }),
});
