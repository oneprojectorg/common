import { resendPhaseInvite } from '@op/common';
import { phaseInviteeRefInputSchema } from '@op/common/client';

import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const resendPhaseInviteRouter = router({
  // The same limit as profile.invite: this sends an invite email. It changes
  // nothing a query shows, so it publishes to no channel.
  resendPhaseInvite: authenticatedConfirmedProcedure({
    rateLimit: { windowSize: 60, maxRequests: 10 },
  })
    .input(phaseInviteeRefInputSchema)
    .mutation(async ({ ctx, input }) => {
      await resendPhaseInvite({
        user: ctx.user,
        phaseId: input.phaseId,
        profileUserId: input.profileUserId,
      });
    }),
});
