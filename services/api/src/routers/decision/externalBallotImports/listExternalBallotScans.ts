import { Channels, listExternalBallotScans } from '@op/common';
import {
  listExternalBallotScansInputSchema,
  paginated,
} from '@op/common/client';

import { externalBallotScanSummaryEncoder } from '../../../encoders/externalBallotImports';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const listExternalBallotScansRouter = router({
  listExternalBallotScans: networkAuthenticatedProcedure()
    .input(listExternalBallotScansInputSchema)
    .output(paginated(externalBallotScanSummaryEncoder))
    .query(async ({ ctx, input }) => {
      const page = await listExternalBallotScans({
        authUserId: ctx.user.id,
        ...input,
      });

      ctx.registerQueryChannels([
        Channels.decisionExternalBallotScans(input.processInstanceId),
      ]);

      return page;
    }),
});
