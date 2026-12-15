import {
  Channels,
  listProposalsWithContent,
  listProposalsWithContentInputSchema,
} from '@op/common';
import { paginated, proposalWithSourcesSchema } from '@op/common/client';

import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const listProposalsWithContentRouter = router({
  listProposalsWithContent: networkAuthenticatedProcedure()
    .input(listProposalsWithContentInputSchema)
    .output(paginated(proposalWithSourcesSchema))
    .query(async ({ ctx, input }) => {
      const result = await listProposalsWithContent({ input, user: ctx.user });

      ctx.registerQueryChannels([
        Channels.decisionProposals(input.processInstanceId),
      ]);

      return result;
    }),
});
