import { Channels, getPhaseInviteeCounts } from '@op/common';
import { list, phaseInviteeCountsInputSchema } from '@op/common/client';

import { phaseInviteeCountsEncoder } from '../../../encoders/phaseInvitees';
import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const getPhaseInviteeCountsRouter = router({
  getPhaseInviteeCounts: authenticatedConfirmedProcedure()
    .input(phaseInviteeCountsInputSchema)
    .output(list(phaseInviteeCountsEncoder))
    .query(async ({ ctx, input }) => {
      const { items, phaseProfileIds, decisionProfileId, processInstanceId } =
        await getPhaseInviteeCounts({ user: ctx.user, ...input });

      // The same changes move the counts as move the list.
      ctx.registerQueryChannels([
        ...phaseProfileIds.map((id) => Channels.profileMembers(id)),
        Channels.profileMembers(decisionProfileId),
        Channels.decisionInstance(processInstanceId),
      ]);

      return { items };
    }),
});
