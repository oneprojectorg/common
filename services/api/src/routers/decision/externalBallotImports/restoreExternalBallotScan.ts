import { Channels, restoreExternalBallotScan } from '@op/common';
import { restoreExternalBallotScanInputSchema } from '@op/common/client';

import { externalBallotScanStateEncoder } from '../../../encoders/externalBallotImports';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const restoreExternalBallotScanRouter = router({
  restoreExternalBallotScan: networkAuthenticatedProcedure()
    .input(restoreExternalBallotScanInputSchema)
    .output(externalBallotScanStateEncoder)
    .mutation(async ({ ctx, input }) => {
      const scan = await restoreExternalBallotScan({
        authUserId: ctx.user.id,
        scanId: input.scanId,
      });

      ctx.registerMutationChannels([
        Channels.decisionExternalBallotScans(scan.processInstanceId),
      ]);

      return scan;
    }),
});
