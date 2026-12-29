import { Channels, getOpenExternalBallotImport } from '@op/common';
import { getOpenExternalBallotImportInputSchema } from '@op/common/client';

import { openExternalBallotImportEncoder } from '../../../encoders/externalBallotImports';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const getOpenExternalBallotImportRouter = router({
  getOpenExternalBallotImport: networkAuthenticatedProcedure()
    .input(getOpenExternalBallotImportInputSchema)
    .output(openExternalBallotImportEncoder)
    .query(async ({ ctx, input }) => {
      const open = await getOpenExternalBallotImport({
        authUserId: ctx.user.id,
        processInstanceId: input.processInstanceId,
      });

      ctx.registerQueryChannels([
        Channels.decisionExternalBallotScans(input.processInstanceId),
      ]);

      return open;
    }),
});
