import { invalidate } from '@op/cache';
import { z } from 'zod';

import { authenticatedConfirmedProcedure, router } from '../../trpcFactory';

export const invalidateMyAccountCacheRouter = router({
  invalidateMyAccountCache: authenticatedConfirmedProcedure()
    .input(z.undefined())
    .output(z.void())
    .mutation(async ({ ctx }) => {
      // An email or phone change runs client-side against GoTrue, so no
      // server mutation busts the cached account row. This purge lets the
      // next getMyAccount read the trigger-synced email.
      await invalidate({
        type: 'user',
        params: [ctx.user.id],
      });
    }),
});
