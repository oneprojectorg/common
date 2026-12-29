import { signExternalBallotUploadUrls } from '@op/common';
import { signExternalBallotUploadUrlsInputSchema } from '@op/common/client';

import { externalBallotUploadUrlsEncoder } from '../../../encoders/externalBallotImports';
import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const signExternalBallotUploadUrlsRouter = router({
  signExternalBallotUploadUrls: networkAuthenticatedProcedure()
    .input(signExternalBallotUploadUrlsInputSchema)
    .output(externalBallotUploadUrlsEncoder)
    .mutation(({ ctx, input }) =>
      signExternalBallotUploadUrls({ authUserId: ctx.user.id, ...input }),
    ),
});
