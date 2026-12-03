import { cache } from '@op/cache';
import { getOrganization, getOrganizationTerms } from '@op/common';
import { Channels } from '@op/common/realtime';
import { z } from 'zod';

import {
  organizationsTermsEncoder,
  organizationsWithProfileEncoder,
} from '../../encoders/organizations';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

const inputSchema = z.object({
  slug: z.string(),
});

export const getOrganizationRouter = router({
  getBySlug: networkAuthenticatedProcedure()
    .input(inputSchema)
    .output(organizationsWithProfileEncoder)
    .query(async ({ ctx, input }) => {
      const { slug } = input;

      const result = await cache({
        type: 'organization',
        params: [slug],
        fetch: () => getOrganization({ slug }),
        options: {
          skipMemCache: true,
        },
      });

      ctx.registerQueryChannels([Channels.profile(result.profile.id)]);

      return organizationsWithProfileEncoder.parse(result);
    }),
  getTerms: networkAuthenticatedProcedure()
    .input(z.object({ id: z.string(), termUri: z.string().optional() }))
    .output(organizationsTermsEncoder)
    .query(async ({ input }) => {
      const { id } = input;

      const result = await getOrganizationTerms({
        organizationId: id,
      });

      return organizationsTermsEncoder.parse(result);
    }),
});
