import { Channels, getExternalBallotPreview } from '@op/common';
import { getExternalBallotPreviewInputSchema } from '@op/common/client';

import { externalBallotBatchSnapshotEncoder } from '../../../encoders/externalBallotBatches';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const getExternalBallotPreviewRouter = router({
  getExternalBallotPreview: networkAuthenticatedProcedure()
    .input(getExternalBallotPreviewInputSchema)
    .output(externalBallotBatchSnapshotEncoder)
    .query(async ({ ctx, input }) => {
      const snapshot = await getExternalBallotPreview({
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
