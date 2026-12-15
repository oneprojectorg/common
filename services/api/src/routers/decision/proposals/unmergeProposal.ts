import {
  Channels,
  getNotificationChannelsForSource,
  unmergeProposal,
} from '@op/common';
import { unmergeProposalInputSchema } from '@op/common/client';

import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const unmergeProposalRouter = router({
  /**
   * Undo a merge: drop the edge, putting the proposal back in every listing
   * with the status it had all along. Same gating as `mergeProposals`.
   */
  unmergeProposal: networkAuthenticatedProcedure()
    .input(unmergeProposalInputSchema)
    .mutation(async ({ ctx, input }) => {
      const {
        relationshipId,
        processInstanceId,
        sourceProposalId,
        targetProposalId,
      } = await unmergeProposal({
        sourceProposalId: input.sourceProposalId,
        user: ctx.user,
      });
      // A soft delete: the bell rows still name the edge afterwards.
      const bells = await getNotificationChannelsForSource({
        type: 'proposalMerge',
        ids: [relationshipId],
      });

      ctx.registerMutationChannels([
        Channels.decisionProposals(processInstanceId),
        Channels.decisionProposal(processInstanceId, sourceProposalId),
        // Absent when the proposal this one was merged into has been deleted.
        ...(targetProposalId
          ? [Channels.decisionProposal(processInstanceId, targetProposalId)]
          : []),
        ...bells,
      ]);
    }),
});
