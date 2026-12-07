import { Channels, resendPhaseInvite } from '@op/common';
import { phaseInviteeRefInputSchema } from '@op/common/client';
import { z } from 'zod';

import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const resendPhaseInviteRouter = router({
  // The same limit as profile.invite: this sends an invite email.
  resendPhaseInvite: authenticatedConfirmedProcedure({
    rateLimit: { windowSize: 60, maxRequests: 10 },
  })
    .input(phaseInviteeRefInputSchema)
    .output(z.void())
    .mutation(async ({ ctx, input }) => {
      const { decisionProfileId, didCreateInvite } = await resendPhaseInvite({
        user: ctx.user,
        phaseId: input.phaseId,
        profileUserId: input.profileUserId,
      });

      // A new pending invite shows in the decision's invite list.
      if (didCreateInvite) {
        ctx.registerMutationChannels([
          Channels.profileMembers(decisionProfileId),
        ]);
      }
    }),
});
