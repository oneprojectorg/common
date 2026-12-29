import { Channels, removeExternalBallotScan } from '@op/common';
import { removeExternalBallotScanInputSchema } from '@op/common/client';

import { externalBallotScanStateEncoder } from '../../../encoders/externalBallotImports';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const removeExternalBallotScanRouter = router({
  removeExternalBallotScan: networkAuthenticatedProcedure()
    .input(removeExternalBallotScanInputSchema)
    .output(externalBallotScanStateEncoder)
    .mutation(async ({ ctx, input }) => {
      const scan = await removeExternalBallotScan({
        authUserId: ctx.user.id,
        scanId: input.scanId,
      });

      ctx.registerMutationChannels([
        Channels.decisionExternalBallotScans(scan.processInstanceId),
      ]);

      return scan;
    }),
});
