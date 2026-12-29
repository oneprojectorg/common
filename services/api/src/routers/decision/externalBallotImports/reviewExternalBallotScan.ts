import { Channels, reviewExternalBallotScan } from '@op/common';
import { reviewExternalBallotScanInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { externalBallotScanStateEncoder } from '../../../encoders/externalBallotImports';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';
import { trackPaperBallotScanReviewed } from '../../../utils/analytics';

export const reviewExternalBallotScanRouter = router({
  reviewExternalBallotScan: networkAuthenticatedProcedure()
    .input(reviewExternalBallotScanInputSchema)
    .output(externalBallotScanStateEncoder)
    .mutation(async ({ ctx, input }) => {
      const scan = await reviewExternalBallotScan({
        authUserId: ctx.user.id,
        ...input,
      });

      ctx.registerMutationChannels([
        Channels.decisionExternalBallotScans(scan.processInstanceId),
      ]);

      waitUntil(
        trackPaperBallotScanReviewed(ctx, {
          processInstanceId: scan.processInstanceId,
        }),
      );

      return scan;
    }),
});
