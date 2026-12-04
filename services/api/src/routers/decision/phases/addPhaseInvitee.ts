import { Channels, addPhaseInvitee } from '@op/common';
import { addPhaseInviteeInputSchema } from '@op/common/client';

import { phaseInviteeEncoder } from '../../../encoders/phaseInvitees';
import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const addPhaseInviteeRouter = router({
  // The same limit as profile.invite: this can send an invite email.
  addPhaseInvitee: authenticatedConfirmedProcedure({
    rateLimit: { windowSize: 60, maxRequests: 10 },
  })
    .input(addPhaseInviteeInputSchema)
    .output(phaseInviteeEncoder)
    .mutation(async ({ ctx, input }) => {
      const { invitee, phaseProfileId, decisionProfileId } =
        await addPhaseInvitee({
          user: ctx.user,
          phaseId: input.phaseId,
          email: input.email,
        });

      // The decision's channel too: adding can create a pending decision
      // invite, which the decision's invite list and role counts show.
      ctx.registerMutationChannels([
        Channels.profileMembers(phaseProfileId),
        Channels.profileMembers(decisionProfileId),
      ]);

      return invitee;
    }),
});
