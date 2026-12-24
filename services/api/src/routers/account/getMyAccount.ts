import { cache } from '@op/cache';
import { CommonError, getNetworkMembership, getUserByAuthId } from '@op/common';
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
            // An account still onboarding is not cached. A read in flight
            // while completeOnboarding stamps `onboardedAt` would otherwise
            // write the old row after the mutation's invalidate, and the
            // next page would send the account back to /start.
            skipCacheWrite: (row) => !row?.onboardedAt,
          },
        }),
        getNetworkMembership(ctx.user.email),
      ]);

      if (!user) {
        // This should never happen, but if it does throw an error so we can investigate.
        throw new CommonError('Common user not found');
      }

      return encodeUser({ user, authUser: ctx.user, isNetworkMember });
    }),
});
