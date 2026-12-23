import { Channels, getExternalBallotScan } from '@op/common';
import { getExternalBallotScanInputSchema } from '@op/common/client';

import { externalBallotScanDetailEncoder } from '../../../encoders/externalBallotImports';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const getExternalBallotScanRouter = router({
  getExternalBallotScan: networkAuthenticatedProcedure()
    .input(getExternalBallotScanInputSchema)
    .output(externalBallotScanDetailEncoder)
    .query(async ({ ctx, input }) => {
      const scan = await getExternalBallotScan({
        authUserId: ctx.user.id,
        scanId: input.scanId,
      });

      ctx.registerQueryChannels([
        Channels.decisionExternalBallotScans(scan.processInstanceId),
      ]);

      return scan;
    }),
});
