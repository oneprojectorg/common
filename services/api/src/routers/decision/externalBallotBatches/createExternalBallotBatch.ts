import { Channels, createExternalBallotBatch } from '@op/common';
import { createExternalBallotBatchInputSchema } from '@op/common/client';

import { createdExternalBallotBatchEncoder } from '../../../encoders/externalBallotBatches';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const createExternalBallotBatchRouter = router({
  createExternalBallotBatch: networkAuthenticatedProcedure()
    .input(createExternalBallotBatchInputSchema)
    .output(createdExternalBallotBatchEncoder)
    .mutation(async ({ ctx, input }) => {
      const created = await createExternalBallotBatch({
        authUserId: ctx.user.id,
        ...input,
      });

      ctx.registerMutationChannels([
        Channels.decisionExternalBallotBatches(input.processInstanceId),
      ]);

      return created;
    }),
});
