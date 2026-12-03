import { Channels, getBallotPrintOptions } from '@op/common';
import { getBallotPrintOptionsInputSchema } from '@op/common/client';

import { ballotPrintOptionsEncoder } from '../../../encoders/ballotBatches';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const getBallotPrintOptionsRouter = router({
  getBallotPrintOptions: networkAuthenticatedProcedure()
    .input(getBallotPrintOptionsInputSchema)
    .output(ballotPrintOptionsEncoder)
    .query(async ({ ctx, input }) => {
      const options = await getBallotPrintOptions({
        authUserId: ctx.user.id,
        processInstanceId: input.processInstanceId,
      });

      ctx.registerQueryChannels([
        Channels.decisionInstance(input.processInstanceId),
        Channels.decisionProposals(input.processInstanceId),
        Channels.decisionBallotBatches(input.processInstanceId),
      ]);

      return options;
    }),
});
