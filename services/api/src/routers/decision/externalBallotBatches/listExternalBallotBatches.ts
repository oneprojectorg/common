import { Channels, listExternalBallotBatches } from '@op/common';
import {
  listExternalBallotBatchesInputSchema,
  paginated,
} from '@op/common/client';

import { externalBallotBatchSummaryEncoder } from '../../../encoders/externalBallotBatches';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const listExternalBallotBatchesRouter = router({
  listExternalBallotBatches: networkAuthenticatedProcedure()
    .input(listExternalBallotBatchesInputSchema)
    .output(paginated(externalBallotBatchSummaryEncoder))
    .query(async ({ ctx, input }) => {
      const page = await listExternalBallotBatches({
        authUserId: ctx.user.id,
        processInstanceId: input.processInstanceId,
        cursor: input.cursor,
        limit: input.limit,
      });

      ctx.registerQueryChannels([
        Channels.decisionExternalBallotBatches(input.processInstanceId),
      ]);

      return page;
    }),
});
