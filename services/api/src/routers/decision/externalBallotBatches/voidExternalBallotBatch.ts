import { Channels, voidExternalBallotBatch } from '@op/common';
import { voidExternalBallotBatchInputSchema } from '@op/common/client';

import { externalBallotBatchSummaryEncoder } from '../../../encoders/externalBallotBatches';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const voidExternalBallotBatchRouter = router({
  voidExternalBallotBatch: networkAuthenticatedProcedure()
    .input(voidExternalBallotBatchInputSchema)
    .output(externalBallotBatchSummaryEncoder)
    .mutation(async ({ ctx, input }) => {
      const batch = await voidExternalBallotBatch({
        authUserId: ctx.user.id,
        batchId: input.batchId,
      });

      ctx.registerMutationChannels([
        Channels.decisionExternalBallotBatches(batch.processInstanceId),
      ]);

      return batch;
    }),
});
