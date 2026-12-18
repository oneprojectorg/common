import { Channels, createProject } from '@op/common';
import { createProjectInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { projectEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackProjectCreated } from '../../utils/analytics';

export const createProjectRouter = router({
  create: networkAuthenticatedProcedure()
    .input(createProjectInputSchema)
    .output(projectEncoder)
    .mutation(async ({ ctx, input }) => {
      const project = await createProject({ data: input, user: ctx.user });

      ctx.registerMutationChannels([Channels.projects()]);

      waitUntil(
        trackProjectCreated({
          ctx,
          project,
          stewardProfileId: input.stewardProfileId,
        }),
      );

      return projectEncoder.parse(project);
    }),
});
