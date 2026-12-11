import { db } from '@op/db/client';
import { postReactions, profiles } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { hasActiveModerationFlag } from '../moderation/moderationVisibility';
import {
  getPostLocation,
  listPostAudience,
  postLocationSchema,
  profileRefSchema,
} from './postAudience';
import { defineVerb } from './verbs/types';
import type { PostReactionSnapshot } from './views';

const EXCERPT_LENGTH = 280;

export interface PostReactionPayload {
  sourceProfileId: string;
  postId: string;
  reactionId?: string;
  reactionType: string;
}

const postReactionContextSchema = z.object({
  reactionId: z.string(),
  reactionType: z.string(),
  reactor: profileRefSchema.extend({ name: z.string() }),
  post: postLocationSchema,
});

export type PostReactionContext = z.infer<typeof postReactionContextSchema>;

export const getPostReactionContext = async ({
  sourceProfileId,
  postId,
  reactionId,
}: PostReactionPayload): Promise<PostReactionContext | null> => {
  const [reaction, reactor, post] = await Promise.all([
    db
      .select({
        id: postReactions.id,
        reactionType: postReactions.reactionType,
      })
      .from(postReactions)
      .where(
        and(
          reactionId ? eq(postReactions.id, reactionId) : undefined,
          eq(postReactions.postId, postId),
          eq(postReactions.profileId, sourceProfileId),
        ),
      )
      .limit(1)
      .then((rows) => rows[0] ?? null),
    db
      .select({ id: profiles.id, type: profiles.type, name: profiles.name })
      .from(profiles)
      .where(eq(profiles.id, sourceProfileId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    getPostLocation(postId),
  ]);

  if (!reaction || !reactor || !post) {
    return null;
  }

  return {
    reactionId: reaction.id,
    reactionType: reaction.reactionType,
    reactor,
    post,
  };
};

export const postReactionAddedVerb = defineVerb({
  verb: Events.postReactionAdded.name,
  load: getPostReactionContext,
  contextSchema: postReactionContextSchema,
  buildActivity: (context, { sourceProfileId, postId }) => ({
    actorId: sourceProfileId,
    objectType: 'postReaction',
    objectId: context.reactionId,
    targetType: 'post',
    targetId: postId,
    snapshot: {
      reactorName: context.reactor.name,
      reactionType: context.reactionType,
      postExcerpt: context.post.content.slice(0, EXCERPT_LENGTH),
      postId,
      organizationSlug: context.post.organization?.slug ?? null,
      decisionSlug: context.post.decisionSlug,
      proposalProfileId: context.post.proposalProfileId,
      threadPostId: context.post.threadPostId,
    } satisfies PostReactionSnapshot,
  }),
  skip: ({ post }, { sourceProfileId }) =>
    post.author?.id === sourceProfileId
      ? 'Reactor wrote the post; no notification'
      : null,
  isSuppressed: ({ postId }) => hasActiveModerationFlag('post', postId),
  resolveRecipients: ({ reactor, post }) =>
    listPostAudience({ post, actor: reactor }),
  messages: {
    gone: 'Reaction is gone; nothing recorded',
    suppressed: 'Moderation hides the post; no notification',
    noRecipients: 'No recipients',
  },
});
