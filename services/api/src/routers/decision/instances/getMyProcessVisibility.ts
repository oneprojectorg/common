import { Channels, getProcessVisibility } from '@op/common';
import { z } from 'zod';

import { authenticatedProcedure, router } from '../../../trpcFactory';

export const getMyProcessVisibilityRouter = router({
  getMyProcessVisibility: authenticatedProcedure()
    .input(z.object({ processInstanceId: z.uuid() }))
    .output(
      z.object({
        isAnonymous: z.boolean(),
        participantNumber: z.number().int().nullable(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const visibility = await getProcessVisibility({
        processInstanceId: input.processInstanceId,
        user: ctx.user,
      });

      ctx.registerQueryChannels([
        Channels.decisionInstance(input.processInstanceId),
      ]);

      return visibility;
    }),
});
