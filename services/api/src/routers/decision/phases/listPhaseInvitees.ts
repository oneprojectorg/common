import { Channels, listPhaseInvitees } from '@op/common';
import { list, phaseInviteesInputSchema } from '@op/common/client';

import { phaseInviteeEncoder } from '../../../encoders/phaseInvitees';
import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const listPhaseInviteesRouter = router({
  listPhaseInvitees: authenticatedConfirmedProcedure()
    .input(phaseInviteesInputSchema)
    .output(list(phaseInviteeEncoder))
    .query(async ({ ctx, input }) => {
      const { items, phaseProfileId, decisionProfileId } =
        await listPhaseInvitees({ user: ctx.user, phaseId: input.phaseId });

      // Accepting the decision invite turns `invited` into `joined`.
      ctx.registerQueryChannels([
        Channels.profileMembers(phaseProfileId),
        Channels.profileMembers(decisionProfileId),
      ]);

      return { items };
    }),
});
