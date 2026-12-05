import { Channels, setProcessVisibility } from '@op/common';
import { z } from 'zod';

import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const setProcessVisibilityRouter = router({
  setProcessVisibility: authenticatedConfirmedProcedure({
    rateLimit: { windowSize: 10, maxRequests: 5 },
  })
    .input(
      z.object({
        processInstanceId: z.uuid(),
        isAnonymous: z.boolean(),
      }),
    )
    .output(
      z.object({
        isAnonymous: z.boolean(),
        name: z.string().nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const visibility = await setProcessVisibility({
        input,
        user: ctx.user,
      });

      ctx.registerMutationChannels([
        Channels.decisionInstance(input.processInstanceId),
      ]);

      return visibility;
    }),
});
