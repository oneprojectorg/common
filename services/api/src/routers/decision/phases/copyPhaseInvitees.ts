import { Channels, copyPhaseInvitees } from '@op/common';
import { copyPhaseInviteesInputSchema } from '@op/common/client';
import { z } from 'zod';

import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const copyPhaseInviteesRouter = router({
  copyPhaseInvitees: authenticatedConfirmedProcedure()
    .input(copyPhaseInviteesInputSchema)
    .output(z.object({ addedCount: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const { addedCount, phaseProfileId, decisionProfileId } =
        await copyPhaseInvitees({
          user: ctx.user,
          phaseId: input.phaseId,
          sourcePhaseId: input.sourcePhaseId,
        });

      // The decision's channel too: copying can create pending decision
      // invites, which the decision's invite list and role counts show.
      if (addedCount > 0) {
        ctx.registerMutationChannels([
          Channels.profileMembers(phaseProfileId),
          Channels.profileMembers(decisionProfileId),
        ]);
      }

      return { addedCount };
    }),
});
