import { listPendingInvites } from '@op/common';
import { list } from '@op/common/client';
import { z } from 'zod';

import { pendingInviteEncoder } from '../../../encoders/';
import { withAuthenticatedPlatformAdmin } from '../../../middlewares/withAuthenticatedPlatformAdmin';
import withRateLimited from '../../../middlewares/withRateLimited';
import { commonProcedure, router } from '../../../trpcFactory';

export const listPendingInvitesRouter = router({
  listPendingInvites: commonProcedure
    .use(withRateLimited({ windowSize: 10, maxRequests: 10 }))
    .use(withAuthenticatedPlatformAdmin)
    .input(z.object({ query: z.string().trim().min(2).max(256) }))
    .output(list(pendingInviteEncoder).extend({ hasMore: z.boolean() }))
    .query(({ input }) => listPendingInvites({ query: input.query })),
});
