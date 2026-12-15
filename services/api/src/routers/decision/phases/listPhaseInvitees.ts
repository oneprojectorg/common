import { Channels, listPhaseInvitees } from '@op/common';
import { listPhaseInviteesInputSchema, paginated } from '@op/common/client';

import { phaseInviteeEncoder } from '../../../encoders/phaseInvitees';
import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const listPhaseInviteesRouter = router({
  listPhaseInvitees: authenticatedConfirmedProcedure()
    .input(listPhaseInviteesInputSchema)
    .output(paginated(phaseInviteeEncoder))
    .query(async ({ ctx, input }) => {
      const {
        items,
        next,
        phaseProfileId,
        decisionProfileId,
        processInstanceId,
      } = await listPhaseInvitees({ user: ctx.user, ...input });

      // Accepting the decision invite turns `invited` into `joined`, and the
      // rules of the phase decide who is a participant.
      ctx.registerQueryChannels([
        Channels.profileMembers(phaseProfileId),
        Channels.profileMembers(decisionProfileId),
        Channels.decisionInstance(processInstanceId),
      ]);

      return { items, next };
    }),
});
