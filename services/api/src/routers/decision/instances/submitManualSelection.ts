import {
  Channels,
  invalidateDecisionInstance,
  submitManualSelection,
} from '@op/common';
import {
  proposalAllocationSchema,
  resultNotificationMessagesSchema,
} from '@op/common/client';
import { waitUntil } from '@vercel/functions';
import { z } from 'zod';

import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';
import { trackManualSelectionSubmitted } from '../../../utils/analytics';

const submitManualSelectionInputSchema = z.object({
  processInstanceId: z.uuid(),
  // Empty confirms a selection that advances nothing.
  proposalIds: z.array(z.uuid()),
  resultNotifications: resultNotificationMessagesSchema.optional(),
  // Validated in the service.
  allocations: z.array(proposalAllocationSchema).optional(),
});

export const submitManualSelectionRouter = router({
  submitManualSelection: authenticatedConfirmedProcedure()
    .input(submitManualSelectionInputSchema)
    .mutation(async ({ ctx, input }) => {
      await submitManualSelection({
        processInstanceId: input.processInstanceId,
        proposalIds: input.proposalIds,
        resultNotifications: input.resultNotifications,
        allocations: input.allocations,
        user: ctx.user,
      });

      // Await — the client refetches `getInstance` immediately after this
      // mutation lands (via the `Channels.decisionInstance` subscription), so
      // the cache must be cleared before we respond or the refetch races back
      // a stale snapshot.
      await invalidateDecisionInstance(input.processInstanceId);

      ctx.registerMutationChannels([
        Channels.decisionInstance(input.processInstanceId),
      ]);

      waitUntil(
        trackManualSelectionSubmitted(ctx, input.processInstanceId, {
          proposal_count: input.proposalIds.length,
        }),
      );
    }),
});
