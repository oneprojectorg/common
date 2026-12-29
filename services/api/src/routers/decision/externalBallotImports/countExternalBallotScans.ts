import { Channels, countExternalBallotScans } from '@op/common';
import { countExternalBallotScansInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { countedExternalBallotScansEncoder } from '../../../encoders/externalBallotImports';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';
import { trackPaperBallotScanCounted } from '../../../utils/analytics';

export const countExternalBallotScansRouter = router({
  countExternalBallotScans: networkAuthenticatedProcedure()
    .input(countExternalBallotScansInputSchema)
    .output(countedExternalBallotScansEncoder)
    .mutation(async ({ ctx, input }) => {
      const result = await countExternalBallotScans({
        authUserId: ctx.user.id,
        ...input,
      });

      // Vote totals refresh from this channel too: a counted scan is a vote.
      ctx.registerMutationChannels([
        Channels.decisionExternalBallotScans(input.processInstanceId),
      ]);

      if (result.counted.length > 0) {
        waitUntil(
          trackPaperBallotScanCounted(ctx, {
            processInstanceId: input.processInstanceId,
            scanCount: result.counted.length,
            reviewedCount: result.reviewedCount,
          }),
        );
      }

      return result;
    }),
});
