import {
  Channels,
  listProposalsWithContent,
  listProposalsWithContentInputSchema,
} from '@op/common';
import { paginated, proposalSchema } from '@op/common/client';

import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const listProposalsWithContentRouter = router({
  listProposalsWithContent: networkAuthenticatedProcedure()
    .input(listProposalsWithContentInputSchema)
    .output(paginated(proposalSchema))
    .query(async ({ ctx, input }) => {
      const result = await listProposalsWithContent({ input, user: ctx.user });

      ctx.registerQueryChannels([
        Channels.decisionProposals(input.processInstanceId),
      ]);

      return result;
    }),
});
