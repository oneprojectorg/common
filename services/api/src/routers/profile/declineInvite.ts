import {
  Channels,
  declineProfileInvite,
  getNotificationChannels,
} from '@op/common';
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
      const { profileId, removedFromProfileIds, resolvedAuthUserIds } =
        await declineProfileInvite({
          inviteId: input.inviteId,
          user: ctx.user,
        });

      // No membership of the profile itself is removed, so no roles event.
      ctx.registerMutationChannels([
        ...[...new Set([profileId, ...removedFromProfileIds])].map((id) =>
          Channels.profileMembers(id),
        ),
        ...getNotificationChannels({ authUserIds: resolvedAuthUserIds }),
      ]);
    }),
});
