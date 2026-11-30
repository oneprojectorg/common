import { listProspectUsers } from '@op/common';
import { list } from '@op/common/client';
import { z } from 'zod';

import { prospectUserEncoder } from '../../../encoders/';
import { withAuthenticatedPlatformAdmin } from '../../../middlewares/withAuthenticatedPlatformAdmin';
import withRateLimited from '../../../middlewares/withRateLimited';
import { commonProcedure, router } from '../../../trpcFactory';

export const listProspectUsersRouter = router({
  listProspectUsers: commonProcedure
    .use(withRateLimited({ windowSize: 10, maxRequests: 10 }))
    .use(withAuthenticatedPlatformAdmin)
    .input(z.object({ query: z.string().max(256) }))
    .output(list(prospectUserEncoder))
    .query(async ({ input }) => {
      const invites = await listProspectUsers({ query: input.query });

      return {
        items: invites.map((invite) =>
          prospectUserEncoder.parse({
            ...invite,
            processInstance: invite.profile.processInstance,
          }),
        ),
      };
    }),
});
