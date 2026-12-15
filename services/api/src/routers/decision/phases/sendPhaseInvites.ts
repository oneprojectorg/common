import { Channels, sendPhaseInvites } from '@op/common';
import {
  phaseInviteesInputSchema,
  sentPhaseInvitesSchema,
} from '@op/common/client';

import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const sendPhaseInvitesRouter = router({
  // The same limit as profile.invite: this sends invite emails.
  sendPhaseInvites: authenticatedConfirmedProcedure({
    rateLimit: { windowSize: 60, maxRequests: 10 },
  })
    .input(phaseInviteesInputSchema)
    .output(sentPhaseInvitesSchema)
    .mutation(async ({ ctx, input }) => {
      const {
        invitedCount,
        phaseProfileId,
        decisionProfileId,
        processInstanceId,
      } = await sendPhaseInvites({ user: ctx.user, phaseId: input.phaseId });

      // The status of the people on the list changes with their invites.
      if (invitedCount > 0) {
        ctx.registerMutationChannels([
          Channels.profileMembers(phaseProfileId),
          Channels.profileMembers(decisionProfileId),
          Channels.decisionInstance(processInstanceId),
        ]);
      }

      return { invitedCount };
    }),
});
