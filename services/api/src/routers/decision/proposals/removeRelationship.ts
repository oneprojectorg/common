import {
  Channels,
  getNotificationChannelsForSource,
  getProposalLikesChannels,
  assertProposalEngagementAccess,
  removeProfileRelationship,
} from '@op/common';
import { ProfileRelationshipType } from '@op/db/schema';

import { proposalRelationshipInputSchema } from '../../../encoders/decision';
import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const removeProposalRelationshipRouter = router({
  /**
   * Unlike/unfollow a proposal. Counterpart of `addProposalRelationship` —
   * see that procedure for why this is confirmed-tier and proposal-only.
   */
  removeProposalRelationship: authenticatedConfirmedProcedure({
    rateLimit: { windowSize: 10, maxRequests: 20 },
  })
    .input(proposalRelationshipInputSchema)
    .mutation(async ({ input, ctx }) => {
      const { targetProfileId, relationshipType } = input;

      const { proposalId, processInstanceId, mergeTargetIds } =
        await assertProposalEngagementAccess({
          user: ctx.user,
          profileId: targetProfileId,
        });

      const { sourceProfileId, removedIds } = await removeProfileRelationship({
        targetProfileId,
        relationshipType,
        authUserId: ctx.user.id,
      });
      // The bell rows keep the follow id after the row is gone.
      const bells =
        relationshipType === ProfileRelationshipType.FOLLOWING
          ? await getNotificationChannelsForSource({
              type: 'proposalFollow',
              ids: removedIds,
            })
          : [];

      ctx.registerMutationChannels([
        ...[proposalId, ...mergeTargetIds].map((id) =>
          Channels.decisionProposal(processInstanceId, id),
        ),
        ...getProposalLikesChannels({
          processInstanceId,
          profileId:
            relationshipType === ProfileRelationshipType.LIKES
              ? sourceProfileId
              : undefined,
        }),
        ...bells,
      ]);
    }),
});
