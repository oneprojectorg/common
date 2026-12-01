import { invalidate } from '@op/cache';
import {
  invalidateProfileCaches,
  updateUserProfile as updateUserProfileService,
} from '@op/common';

import { encodeUser, userEncoder } from '../../encoders';
import { authenticatedConfirmedProcedure, router } from '../../trpcFactory';
import { updateUserProfileDataSchema } from '../shared/profile';

const updateUserProfile = router({
  updateUserProfile: authenticatedConfirmedProcedure({
    rateLimit: { windowSize: 10, maxRequests: 3 },
  })
    .input(updateUserProfileDataSchema)
    .output(userEncoder)
    .mutation(async ({ input, ctx }) => {
      const { user } = ctx;

      const result = await updateUserProfileService({
        input,
        user,
      });

      await Promise.all([
        invalidate({ type: 'user', params: [user.id] }),
        result.profileId
          ? invalidateProfileCaches({ profileId: result.profileId })
          : undefined,
      ]);

      return encodeUser({ user: result, authUser: user });
    }),
});

export default updateUserProfile;
