import { syncEmailChange as syncEmailChangeService } from '@op/common';
import { z } from 'zod';

import { authenticatedConfirmedProcedure, router } from '../../trpcFactory';

export const syncEmailChange = router({
  syncEmailChange: authenticatedConfirmedProcedure()
    .output(z.void())
    .mutation(({ ctx }) => syncEmailChangeService({ authUserId: ctx.user.id })),
});
