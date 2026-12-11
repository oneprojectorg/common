import {
  Channels,
  acceptProposalInvite,
  getNotificationChannels,
} from '@op/common';
import { z } from 'zod';

import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const acceptProposalInviteRouter = router({
  acceptProposalInvite: networkAuthenticatedProcedure()
    .input(z.object({ profileId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const { profileUser, joinedDecisionProfileId, resolvedAuthUserIds } =
        await acceptProposalInvite({
          profileId: input.profileId,
          user: ctx.user,
        });

      ctx.registerMutationChannels([
        Channels.profileMembers(profileUser.profileId),
        ...(joinedDecisionProfileId
          ? [Channels.profileMembers(joinedDecisionProfileId)]
          : []),
        ...getNotificationChannels({ authUserIds: resolvedAuthUserIds }),
      ]);
    }),
});
