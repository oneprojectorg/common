import { Channels, setProjectUpdateCadence } from '@op/common';
import { setProjectUpdateCadenceInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { projectEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackProjectUpdateCadenceSet } from '../../utils/analytics';

export const setProjectUpdateCadenceRouter = router({
  setUpdateCadence: networkAuthenticatedProcedure()
    .input(setProjectUpdateCadenceInputSchema)
    .output(projectEncoder)
    .mutation(async ({ ctx, input }) => {
      const project = await setProjectUpdateCadence({
        ...input,
        user: ctx.user,
      });

      ctx.registerMutationChannels([
        Channels.project(project.id),
        Channels.projects(),
      ]);

      waitUntil(trackProjectUpdateCadenceSet({ ctx, project }));

      return projectEncoder.parse(project);
    }),
});
