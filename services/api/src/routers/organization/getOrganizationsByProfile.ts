import { getOrganizationsByProfile } from '@op/common';
import { list } from '@op/common/client';
import { Channels } from '@op/common/realtime';
import { z } from 'zod';

import { organizationsWithProfileEncoder } from '../../encoders/organizations';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const getOrganizationsByProfileRouter = router({
  getOrganizationsByProfile: networkAuthenticatedProcedure()
    .input(z.object({ profileId: z.uuid() }))
    .output(list(organizationsWithProfileEncoder))
    .query(async ({ ctx, input }) => {
      const { profileId } = input;

      const organizations = await getOrganizationsByProfile(profileId);

      ctx.registerQueryChannels(
        organizations.map((org) => Channels.profile(org.profile.id)),
      );

      return {
        items: organizations.map((org) =>
          organizationsWithProfileEncoder.parse(org),
        ),
      };
    }),
});
