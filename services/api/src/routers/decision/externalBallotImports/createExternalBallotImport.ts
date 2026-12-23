import { Channels, createExternalBallotImport } from '@op/common';
import { createExternalBallotImportInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { createdExternalBallotImportEncoder } from '../../../encoders/externalBallotImports';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';
import { trackPaperBallotImportCreated } from '../../../utils/analytics';

export const createExternalBallotImportRouter = router({
  createExternalBallotImport: networkAuthenticatedProcedure()
    .input(createExternalBallotImportInputSchema)
    .output(createdExternalBallotImportEncoder)
    .mutation(async ({ ctx, input }) => {
      const { source, ...upload } = input;
      const created = await createExternalBallotImport({
        authUserId: ctx.user.id,
        ...upload,
      });

      ctx.registerMutationChannels([
        Channels.decisionExternalBallotScans(input.processInstanceId),
      ]);

      waitUntil(
        trackPaperBallotImportCreated(ctx, {
          processInstanceId: input.processInstanceId,
          importId: input.importId,
          fileCount: created.scanIds.length,
          source,
        }),
      );

      return created;
    }),
});
