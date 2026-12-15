import { Channels, getExternalBallotOptions } from '@op/common';
import { getExternalBallotOptionsInputSchema } from '@op/common/client';

import { externalBallotOptionsEncoder } from '../../../encoders/externalBallotBatches';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const getExternalBallotOptionsRouter = router({
  getExternalBallotOptions: networkAuthenticatedProcedure()
    .input(getExternalBallotOptionsInputSchema)
    .output(externalBallotOptionsEncoder)
    .query(async ({ ctx, input }) => {
      const options = await getExternalBallotOptions({
        authUserId: ctx.user.id,
        processInstanceId: input.processInstanceId,
      });

      ctx.registerQueryChannels([
        Channels.decisionInstance(input.processInstanceId),
        Channels.decisionProposals(input.processInstanceId),
        Channels.decisionExternalBallotBatches(input.processInstanceId),
      ]);

      return options;
    }),
});
