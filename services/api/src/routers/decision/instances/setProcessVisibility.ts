import { Channels, setProcessVisibility } from '@op/common';
import { waitUntil } from '@vercel/functions';
import { z } from 'zod';

import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';
import { trackProcessVisibilityChanged } from '../../../utils/analytics';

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
        participantNumber: z.number().int().nullable(),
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
      waitUntil(
        trackProcessVisibilityChanged({
          ctx,
          processInstanceId: input.processInstanceId,
          isAnonymous: visibility.isAnonymous,
        }),
      );

      return visibility;
    }),
});
