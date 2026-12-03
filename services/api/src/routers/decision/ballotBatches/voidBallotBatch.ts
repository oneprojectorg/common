import { Channels, voidBallotBatch } from '@op/common';
import { voidBallotBatchInputSchema } from '@op/common/client';

import { ballotBatchSummaryEncoder } from '../../../encoders/ballotBatches';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const voidBallotBatchRouter = router({
  voidBallotBatch: networkAuthenticatedProcedure()
    .input(voidBallotBatchInputSchema)
    .output(ballotBatchSummaryEncoder)
    .mutation(async ({ ctx, input }) => {
      const batch = await voidBallotBatch({
        authUserId: ctx.user.id,
        batchId: input.batchId,
      });

      ctx.registerMutationChannels([
        Channels.decisionBallotBatches(batch.processInstanceId),
      ]);

      return batch;
    }),
});
