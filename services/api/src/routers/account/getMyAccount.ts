import { cache } from '@op/cache';
import { CommonError, getNetworkMembership, getUserByAuthId } from '@op/common';
import { Channels } from '@op/common/realtime';
import { z } from 'zod';

import { encodeUser, userEncoder } from '../../encoders';
import { openProcedure, router } from '../../trpcFactory';

export const getMyAccount = router({
  getMyAccount: openProcedure()
    .input(z.undefined())
    .output(userEncoder.nullable())
    .query(async ({ ctx }) => {
      // No session → no account. Anonymous sign-ins do have one (the signup
      // trigger creates a users row for every auth user), so they fall through.
      if (!ctx.user) {
        return null;
      }

      const { id } = ctx.user;

      // Account and network membership are independent cached lookups.
      const [user, isNetworkMember] = await Promise.all([
        cache({
          type: 'user',
          params: [id],
          fetch: async () => {
            return await getUserByAuthId({
              authUserId: id,
              includePermissions: true,
            });
          },
          options: {
            skipMemCache: true,
          },
        }),
        getNetworkMembership(ctx.user.email),
      ]);

      if (!user) {
        // This should never happen, but if it does throw an error so we can investigate.
        throw new CommonError('Common user not found');
      }

      const { currentOrganization } = user;
      const embeddedProfileIds = new Set(
        [
          user.profileId,
          user.currentProfileId,
          currentOrganization && !Array.isArray(currentOrganization)
            ? currentOrganization.profile?.id
            : undefined,
          ...user.organizationUsers.map(
            (orgUser) => orgUser.organization?.profile?.id,
          ),
          ...user.profileUsers.map((profileUser) => profileUser.profile?.id),
        ].filter((profileId) => typeof profileId === 'string'),
      );
      ctx.registerQueryChannels(
        [...embeddedProfileIds].map((profileId) => Channels.profile(profileId)),
      );

      return encodeUser({ user, authUser: ctx.user, isNetworkMember });
    }),
});
