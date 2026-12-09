import { Channels, addPhaseInvitee } from '@op/common';
import { addPhaseInviteeInputSchema } from '@op/common/client';

import { phaseInviteeEncoder } from '../../../encoders/phaseInvitees';
import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const addPhaseInviteeRouter = router({
  // One add every two seconds: each call can send an invite email.
  addPhaseInvitee: authenticatedConfirmedProcedure({
    rateLimit: { windowSize: 60, maxRequests: 30 },
  })
    .input(addPhaseInviteeInputSchema)
    .output(phaseInviteeEncoder)
    .mutation(async ({ ctx, input }) => {
      const { invitee, phaseProfileId, decisionProfileId, processInstanceId } =
        await addPhaseInvitee({
          user: ctx.user,
          phaseId: input.phaseId,
          email: input.email,
        });

      // Adding can create a pending decision invite, and the invite list
      // decides what the person may do.
      ctx.registerMutationChannels([
        Channels.profileMembers(phaseProfileId),
        Channels.profileMembers(decisionProfileId),
        Channels.decisionInstance(processInstanceId),
      ]);

      return invitee;
    }),
});
