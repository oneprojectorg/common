import { Channels, getExternalBallotScanCounts } from '@op/common';
import { getExternalBallotScanCountsInputSchema } from '@op/common/client';

import { externalBallotScanCountsEncoder } from '../../../encoders/externalBallotImports';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const getExternalBallotScanCountsRouter = router({
  getExternalBallotScanCounts: networkAuthenticatedProcedure()
    .input(getExternalBallotScanCountsInputSchema)
    .output(externalBallotScanCountsEncoder)
    .query(async ({ ctx, input }) => {
      const counts = await getExternalBallotScanCounts({
        authUserId: ctx.user.id,
        ...input,
      });

      ctx.registerQueryChannels([
        Channels.decisionExternalBallotScans(input.processInstanceId),
      ]);

      return counts;
    }),
});
