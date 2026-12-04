import { Channels, declineProfileInvite } from '@op/common';
import { z } from 'zod';

import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const declineInviteRouter = router({
  declineInvite: networkAuthenticatedProcedure()
    .input(
      z.object({
        inviteId: z.string().uuid(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { profileId, removedFromProfileIds } = await declineProfileInvite({
        inviteId: input.inviteId,
        user: ctx.user,
      });

      // The pending invite is gone from the profile's list, and so is the
      // person from every phase list that showed them as invited. No
      // membership of the profile itself is removed, so no roles event.
      ctx.registerMutationChannels(
        [...new Set([profileId, ...removedFromProfileIds])].map((id) =>
          Channels.profileMembers(id),
        ),
      );
    }),
});
