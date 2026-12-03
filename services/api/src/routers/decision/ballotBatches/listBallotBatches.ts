import { Channels, listBallotBatches } from '@op/common';
import { listBallotBatchesInputSchema, paginated } from '@op/common/client';

import { ballotBatchSummaryEncoder } from '../../../encoders/ballotBatches';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const listBallotBatchesRouter = router({
  listBallotBatches: networkAuthenticatedProcedure()
    .input(listBallotBatchesInputSchema)
    .output(paginated(ballotBatchSummaryEncoder))
    .query(async ({ ctx, input }) => {
      const page = await listBallotBatches({
        authUserId: ctx.user.id,
        processInstanceId: input.processInstanceId,
        cursor: input.cursor,
        limit: input.limit,
      });

      ctx.registerQueryChannels([
        Channels.decisionBallotBatches(input.processInstanceId),
      ]);

      return page;
    }),
});
