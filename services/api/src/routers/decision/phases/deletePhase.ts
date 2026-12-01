import { Channels, deletePhase } from '@op/common';
import { z } from 'zod';

import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const deletePhaseRouter = router({
  deletePhase: authenticatedConfirmedProcedure({
    rateLimit: { windowSize: 60, maxRequests: 30 },
  })
    .input(z.object({ phaseId: z.uuid() }))
    .mutation(async ({ ctx, input }) => {
      const { processInstanceId } = await deletePhase({
        user: ctx.user,
        phaseId: input.phaseId,
      });

      ctx.registerMutationChannels([
        Channels.decisionInstance(processInstanceId),
      ]);
    }),
});
