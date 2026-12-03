import { getProfile, listProfiles } from '@op/common';
import { PAGE_LIMIT, paginated } from '@op/common/client';
import { Channels } from '@op/common/realtime';
import { EntityType } from '@op/db/schema';
import { z } from 'zod';

import { profileEncoder } from '../../encoders/profiles';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { dbFilter } from '../../utils';

const inputSchema = z.object({
  slug: z.string(),
});

// Use the profile encoder directly
const universalProfileSchema = profileEncoder;

export const getProfileRouter = router({
  list: networkAuthenticatedProcedure()
    .input(
      dbFilter
        .extend({
          types: z.array(z.enum(EntityType)).optional(),
          orderBy: z.enum(['createdAt', 'updatedAt', 'name']).optional(),
          focusAreaIds: z.array(z.uuid()).max(50).optional(),
          strategyIds: z.array(z.uuid()).max(50).optional(),
        })
        .optional(),
    )
    .output(paginated(universalProfileSchema))
    .query(async ({ input }) => {
      const {
        limit = PAGE_LIMIT.sm,
        cursor,
        orderBy,
        dir,
        types,
        focusAreaIds,
        strategyIds,
      } = input ?? {};
      const { items, next } = await listProfiles({
        cursor,
        limit,
        orderBy,
        dir,
        types,
        focusAreaIds,
        strategyIds,
      });

      return {
        items: items.map((profile) => universalProfileSchema.parse(profile)),
        next,
      };
    }),
  getBySlug: networkAuthenticatedProcedure()
    .input(inputSchema)
    .output(universalProfileSchema)
    .query(async ({ ctx, input }) => {
      const { slug } = input;
      const { user } = ctx;

      // Use the profile service to get profile data
      const profile = await getProfile({
        slug,
        user,
      });

      ctx.registerQueryChannels([Channels.profile(profile.id)]);

      // Return the profile data using the profile encoder
      return universalProfileSchema.parse(profile);
    }),
});
