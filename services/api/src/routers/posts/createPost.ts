import { Channels, createPost as createPostService } from '@op/common';
import type { ChannelName } from '@op/common';
import { createPostSchema } from '@op/types';
import { waitUntil } from '@vercel/functions';

import { postsEncoder } from '../../encoders';
import { authenticatedConfirmedProcedure, router } from '../../trpcFactory';
import {
  trackProjectUpdatePosted,
  trackProposalCommented,
} from '../../utils/analytics';
import { getProjectIdByProfileId } from '../../utils/getProjectIdByProfileId';

const outputSchema = postsEncoder;

export const createPost = router({
  createPost: authenticatedConfirmedProcedure()
    .input(createPostSchema)
    .output(outputSchema)
    .mutation(async ({ input, ctx }) => {
      const post = await createPostService({
        ...input,
        authUserId: ctx.user.id,
      });

      const channels: ChannelName[] = [];
      if (input.profileId) {
        channels.push(Channels.profilePosts(input.profileId));
      }
      if (input.parentPostId) {
        channels.push(Channels.postComments(input.parentPostId));
      }
      if (channels.length > 0) {
        ctx.registerMutationChannels(channels);
      }

      if (input.proposalId && input.processInstanceId) {
        waitUntil(
          trackProposalCommented(
            ctx,
            input.processInstanceId,
            input.proposalId,
          ),
        );
      }

      const { profileId, parentPostId, attachmentIds = [] } = input;
      const authorProfileId = post.profileId;
      if (profileId && !parentPostId && authorProfileId) {
        waitUntil(
          (async () => {
            // Only a project profile has a project row; this read stays off
            // the response path.
            const projectId = await getProjectIdByProfileId({ profileId });
            if (projectId) {
              await trackProjectUpdatePosted({
                ctx,
                projectId,
                profileId,
                postId: post.id,
                authorProfileId,
                attachmentCount: attachmentIds.length,
              });
            }
          })(),
        );
      }

      return outputSchema.parse(post);
    }),
});
