import { Channels, getProcessProjectPhases } from '@op/common';
import { getProjectPhasesInputSchema } from '@op/common/client';

import { projectPhasesEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const getProjectPhasesRouter = router({
  getPhases: networkAuthenticatedProcedure()
    .input(getProjectPhasesInputSchema)
    .output(projectPhasesEncoder)
    .query(async ({ ctx, input }) => {
      const phases = await getProcessProjectPhases({
        user: ctx.user,
        processInstanceId: input.processInstanceId,
      });

      ctx.registerQueryChannels([
        Channels.decisionInstance(input.processInstanceId),
      ]);

      return projectPhasesEncoder.parse({ phases });
    }),
});
