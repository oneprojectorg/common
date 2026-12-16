import { deletePostById, getNotificationChannelsForSource } from '@op/common';
import { realtime } from '@op/realtime/server';
import { waitUntil } from '@vercel/functions';
import { z } from 'zod';

import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const deletePost = router({
  deletePost: networkAuthenticatedProcedure({
    rateLimit: { windowSize: 10, maxRequests: 5 },
  })
    .input(
      z.object({
        id: z.string().describe('The ID of the post to delete'),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const bells = await getNotificationChannelsForSource({
        type: 'post',
        ids: [input.id],
      });
      await deletePostById({ postId: input.id, user: ctx.user });
      waitUntil(realtime.publishMany(bells, { mutationId: ctx.requestId }));
    }),
});
