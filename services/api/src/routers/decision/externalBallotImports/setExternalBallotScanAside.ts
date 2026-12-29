import { Channels, setExternalBallotScanAside } from '@op/common';
import { setExternalBallotScanAsideInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { externalBallotScanStateEncoder } from '../../../encoders/externalBallotImports';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';
import { trackPaperBallotScanSetAside } from '../../../utils/analytics';

export const setExternalBallotScanAsideRouter = router({
  setExternalBallotScanAside: networkAuthenticatedProcedure()
    .input(setExternalBallotScanAsideInputSchema)
    .output(externalBallotScanStateEncoder)
    .mutation(async ({ ctx, input }) => {
      const scan = await setExternalBallotScanAside({
        authUserId: ctx.user.id,
        ...input,
      });

      ctx.registerMutationChannels([
        Channels.decisionExternalBallotScans(scan.processInstanceId),
      ]);

      waitUntil(
        trackPaperBallotScanSetAside(ctx, {
          processInstanceId: scan.processInstanceId,
          reason: input.reason,
        }),
      );

      return scan;
    }),
});
