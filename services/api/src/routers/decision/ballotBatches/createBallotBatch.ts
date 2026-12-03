import { Channels, createBallotBatch } from '@op/common';
import { createBallotBatchInputSchema } from '@op/common/client';

import { createdBallotBatchEncoder } from '../../../encoders/ballotBatches';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const createBallotBatchRouter = router({
  createBallotBatch: networkAuthenticatedProcedure()
    .input(createBallotBatchInputSchema)
    .output(createdBallotBatchEncoder)
    .mutation(async ({ ctx, input }) => {
      const created = await createBallotBatch({
        authUserId: ctx.user.id,
        ...input,
      });

      ctx.registerMutationChannels([
        Channels.decisionBallotBatches(input.processInstanceId),
      ]);

      return created;
    }),
});
