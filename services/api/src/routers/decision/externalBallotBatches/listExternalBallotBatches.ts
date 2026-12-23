import { Channels, listExternalBallotBatches } from '@op/common';
import {
  listExternalBallotBatchesInputSchema,
  paginated,
} from '@op/common/client';

import { externalBallotBatchListItemEncoder } from '../../../encoders/externalBallotBatches';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const listExternalBallotBatchesRouter = router({
  listExternalBallotBatches: networkAuthenticatedProcedure()
    .input(listExternalBallotBatchesInputSchema)
    .output(paginated(externalBallotBatchListItemEncoder))
    .query(async ({ ctx, input }) => {
      const page = await listExternalBallotBatches({
        authUserId: ctx.user.id,
        processInstanceId: input.processInstanceId,
        cursor: input.cursor,
        limit: input.limit,
      });

      ctx.registerQueryChannels([
        Channels.decisionExternalBallotBatches(input.processInstanceId),
        // Each batch's counted count changes as its sheets are counted.
        Channels.decisionExternalBallotScans(input.processInstanceId),
      ]);

      return page;
    }),
});
