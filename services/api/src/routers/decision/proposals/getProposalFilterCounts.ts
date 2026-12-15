import {
  Channels,
  getProposalFilterCounts,
  getProposalLikesChannels,
} from '@op/common';
import { proposalFilterCountsSchema } from '@op/common/client';

import { proposalLocationsFilterSchema } from '../../../encoders/decision';
import { openProcedure, router } from '../../../trpcFactory';

export const getProposalFilterCountsRouter = router({
  /**
   * How many proposals each filter-sheet option would show, under the same
   * filters and access rules as `listProposals`.
   */
  getProposalFilterCounts: openProcedure({
    rateLimit: { windowSize: 10, maxRequests: 100 },
  })
    .input(proposalLocationsFilterSchema)
    .output(proposalFilterCountsSchema)
    .query(async ({ ctx, input }) => {
      const { counts, currentProfileId } = await getProposalFilterCounts({
        input,
        user: ctx.user,
      });

      ctx.registerQueryChannels([
        Channels.decisionProposals(input.processInstanceId),
        ...getProposalLikesChannels({
          processInstanceId: input.processInstanceId,
          profileId: currentProfileId,
        }),
      ]);

      return counts;
    }),
});
