import {
  channelsForPost,
  getNotificationChannelsForSource,
  toggleLike,
} from '@op/common';
import { z } from 'zod';

import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

const toggleLikeOutput = z.object({
  action: z.enum(['added', 'removed']),
});

const likeProcedure = networkAuthenticatedProcedure({
  rateLimit: { windowSize: 10, maxRequests: 20 },
});

export const likesRouter = router({
  toggleLike: likeProcedure
    .input(
      z.object({
        postId: z.uuid(),
      }),
    )
    .output(toggleLikeOutput)
    .mutation(async ({ input, ctx }) => {
      const { postId } = input;
      const { action, context, removedReactionIds } = await toggleLike({
        user: ctx.user,
        postId,
      });
      // The bell rows keep the reaction id after the reaction row is gone.
      const bells = await getNotificationChannelsForSource({
        type: 'postReaction',
        ids: removedReactionIds,
      });

      ctx.registerMutationChannels([...channelsForPost(context), ...bells]);

      return toggleLikeOutput.parse({ action });
    }),
});
