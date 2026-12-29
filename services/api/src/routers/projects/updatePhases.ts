import {
  Channels,
  invalidateDecisionInstance,
  updateProjectPhases,
} from '@op/common';
import { updateProjectPhasesInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { projectPhasesEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackProjectPhasesChanged } from '../../utils/analytics';

export const updateProjectPhasesRouter = router({
  updatePhases: networkAuthenticatedProcedure()
    .input(updateProjectPhasesInputSchema)
    .output(projectPhasesEncoder)
    .mutation(async ({ ctx, input }) => {
      const { phases, addedCount, removedCount, renamedCount, recoloredCount } =
        await updateProjectPhases({ ...input, user: ctx.user });

      // The process's cached read holds its config, the phases included.
      await invalidateDecisionInstance(input.processInstanceId);

      ctx.registerMutationChannels([
        Channels.decisionInstance(input.processInstanceId),
        Channels.projects(),
      ]);

      waitUntil(
        trackProjectPhasesChanged({
          ctx,
          processInstanceId: input.processInstanceId,
          phaseCount: phases.length,
          addedCount,
          removedCount,
          renamedCount,
          recoloredCount,
        }),
      );

      return projectPhasesEncoder.parse({ phases });
    }),
});
