import { invalidate } from '@op/cache';
import {
  Channels,
  deleteProposal as deleteProposalService,
  getNotificationChannelsForSource,
} from '@op/common';
import { realtime } from '@op/realtime/server';
import { waitUntil } from '@vercel/functions';
import { z } from 'zod';

import { authenticatedProcedure, router } from '../../../trpcFactory';

export const deleteProposalRouter = router({
  deleteProposal: authenticatedProcedure({
    rateLimit: { windowSize: 10, maxRequests: 5 },
  })
    .input(
      z.object({
        proposalId: z.uuid(),
      }),
    )
    .output(
      z.object({
        deletedId: z.string(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { user, logger } = ctx;

      const bells = await getNotificationChannelsForSource({
        type: 'proposal',
        ids: [input.proposalId],
      });
      const result = await deleteProposalService({
        proposalId: input.proposalId,
        user,
      });

      waitUntil(
        invalidate({
          type: 'decision',
          params: [result.processInstanceId, 'submitters:v2'],
        }),
      );

      ctx.registerMutationChannels([
        Channels.decisionProposals(result.processInstanceId),
        Channels.decisionProposal(result.processInstanceId, input.proposalId),
      ]);
      waitUntil(realtime.publishMany(bells, { mutationId: ctx.requestId }));

      logger.info('Proposal deleted', {
        userId: user.id,
        proposalId: input.proposalId,
      });

      return { deletedId: result.deletedId };
    }),
});
