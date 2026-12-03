import { updateOrganization } from '@op/common';
import { Channels } from '@op/common/realtime';
import { waitUntil } from '@vercel/functions';

import { organizationsEncoder } from '../../encoders/organizations';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackFundingToggle } from '../../utils/analytics';
import { updateOrganizationInputSchema } from './validators';

export const updateOrganizationRouter = router({
  update: networkAuthenticatedProcedure({
    rateLimit: { windowSize: 10, maxRequests: 20 },
  })
    .input(updateOrganizationInputSchema)
    .output(organizationsEncoder)
    .mutation(async ({ ctx, input }) => {
      const { user } = ctx;

      const org = await updateOrganization({
        id: input.id,
        data: input,
        user,
      });

      ctx.registerMutationChannels([Channels.profile(org.profile.id)]);

      // Track funding toggle analytics if funding status changed (non-blocking)
      if (
        input.isOfferingFunds !== undefined ||
        input.isReceivingFunds !== undefined
      ) {
        if (user) {
          waitUntil(
            trackFundingToggle(
              { organizationId: input.id },
              {
                isOfferingFunds: input.isOfferingFunds,
                isReceivingFunds: input.isReceivingFunds,
              },
            ),
          );
        }
      }

      return organizationsEncoder.parse(org);
    }),
});
