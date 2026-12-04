import { Channels, removePhaseInvitee } from '@op/common';
import { phaseInviteeRefInputSchema } from '@op/common/client';
import { z } from 'zod';

import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const removePhaseInviteeRouter = router({
  removePhaseInvitee: authenticatedConfirmedProcedure()
    .input(phaseInviteeRefInputSchema)
    .output(z.void())
    .mutation(async ({ ctx, input }) => {
      const { phaseProfileId } = await removePhaseInvitee({
        user: ctx.user,
        phaseId: input.phaseId,
        profileUserId: input.profileUserId,
      });

      ctx.registerMutationChannels([Channels.profileMembers(phaseProfileId)]);
    }),
});
