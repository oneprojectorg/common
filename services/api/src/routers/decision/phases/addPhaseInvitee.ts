import { Channels, addPhaseInvitee } from '@op/common';
import { addPhaseInviteeInputSchema } from '@op/common/client';

import { phaseInviteeEncoder } from '../../../encoders/phaseInvitees';
import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const addPhaseInviteeRouter = router({
  // An admin adds a list one person at a time, and each call sends at most
  // one invite email: one add every two seconds, half the default rate.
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

      // The decision's channel too: adding can create a pending decision
      // invite, which the decision's invite list and role counts show. The
      // instance's channel: the invite list decides what the person may do.
      ctx.registerMutationChannels([
        Channels.profileMembers(phaseProfileId),
        Channels.profileMembers(decisionProfileId),
        Channels.decisionInstance(processInstanceId),
      ]);

      return invitee;
    }),
});
