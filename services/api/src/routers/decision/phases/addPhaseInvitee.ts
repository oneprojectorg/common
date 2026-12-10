import { Channels, addPhaseInvitee } from '@op/common';
import {
  PHASE_INVITEE_ADDS_PER_MINUTE,
  addPhaseInviteeInputSchema,
} from '@op/common/client';

import { phaseInviteeEncoder } from '../../../encoders/phaseInvitees';
import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const addPhaseInviteeRouter = router({
  addPhaseInvitee: authenticatedConfirmedProcedure({
    rateLimit: { windowSize: 60, maxRequests: PHASE_INVITEE_ADDS_PER_MINUTE },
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
