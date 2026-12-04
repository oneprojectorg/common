import { Channels, copyPhaseInvitees } from '@op/common';
import { copyPhaseInviteesInputSchema } from '@op/common/client';
import { z } from 'zod';

import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const copyPhaseInviteesRouter = router({
  copyPhaseInvitees: authenticatedConfirmedProcedure()
    .input(copyPhaseInviteesInputSchema)
    .output(z.object({ addedCount: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const { addedCount, phaseProfileId } = await copyPhaseInvitees({
        user: ctx.user,
        phaseId: input.phaseId,
        sourcePhaseId: input.sourcePhaseId,
      });

      if (addedCount > 0) {
        ctx.registerMutationChannels([Channels.profileMembers(phaseProfileId)]);
      }

      return { addedCount };
    }),
});
