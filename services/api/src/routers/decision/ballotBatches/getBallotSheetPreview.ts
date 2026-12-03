import { Channels, getBallotSheetPreview } from '@op/common';
import { getBallotSheetPreviewInputSchema } from '@op/common/client';

import { ballotBatchSnapshotEncoder } from '../../../encoders/ballotBatches';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const getBallotSheetPreviewRouter = router({
  getBallotSheetPreview: networkAuthenticatedProcedure()
    .input(getBallotSheetPreviewInputSchema)
    .output(ballotBatchSnapshotEncoder)
    .query(async ({ ctx, input }) => {
      const snapshot = await getBallotSheetPreview({
        authUserId: ctx.user.id,
        processInstanceId: input.processInstanceId,
        taxonomyTermId: input.taxonomyTermId,
      });

      ctx.registerQueryChannels([
        Channels.decisionInstance(input.processInstanceId),
        Channels.decisionProposals(input.processInstanceId),
      ]);

      return snapshot;
    }),
});
