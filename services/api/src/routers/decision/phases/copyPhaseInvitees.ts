import { Channels, copyPhaseInvitees } from '@op/common';
import { copyPhaseInviteesInputSchema } from '@op/common/client';
import { z } from 'zod';

import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const copyPhaseInviteesRouter = router({
  copyPhaseInvitees: authenticatedConfirmedProcedure()
    .input(copyPhaseInviteesInputSchema)
    .output(z.object({ addedCount: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const {
        addedCount,
        invitedCount,
        phaseProfileId,
        decisionProfileId,
        processInstanceId,
      } = await copyPhaseInvitees({
        user: ctx.user,
        phaseId: input.phaseId,
        sourcePhaseId: input.sourcePhaseId,
      });

      // The decision's channel too: copying can create pending decision
      // invites, which the decision's invite list and role counts show. A
      // retry can create invites and add nobody.
      if (addedCount > 0 || invitedCount > 0) {
        ctx.registerMutationChannels([
          Channels.profileMembers(phaseProfileId),
          Channels.profileMembers(decisionProfileId),
          Channels.decisionInstance(processInstanceId),
        ]);
      }

      return { addedCount };
    }),
});
