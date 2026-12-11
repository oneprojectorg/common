import { db } from '@op/db/client';
import { posts, profiles } from '@op/db/schema';
import { Events } from '@op/events';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { hasActiveModerationFlag } from '../moderation/moderationVisibility';
import {
  getPostLocation,
  listPostAudience,
  postLocationSchema,
  profileRefSchema,
} from './postAudience';
import { defineVerb } from './verbs/types';
import type { PostCommentSnapshot } from './views';

const EXCERPT_LENGTH = 280;

export interface PostCommentPayload {
  postId: string;
  parentPostId: string;
  authorProfileId: string;
}

const commenterSchema = profileRefSchema.extend({ name: z.string() });

const groupedContextSchema = z.object({
  commenter: commenterSchema,
  commentContent: z.string(),
  parent: postLocationSchema,
});

// A run whose record-activity step finished before the parent's fields were
// grouped resumes with this flat context.
const flatContextSchema = z
  .object({
    commenter: commenterSchema,
    commentContent: z.string(),
    parentContent: z.string(),
    parentAuthor: profileRefSchema.nullable(),
    parentOrganization: z
      .object({ profileId: z.string(), slug: z.string() })
      .nullable(),
    decisionSlug: z.string().nullable(),
    threadPostId: z.string(),
  })
  .transform((flat): z.infer<typeof groupedContextSchema> => ({
    commenter: flat.commenter,
    commentContent: flat.commentContent,
    parent: {
      content: flat.parentContent,
      author: flat.parentAuthor,
      organization: flat.parentOrganization,
      decisionSlug: flat.decisionSlug,
      proposalProfileId: null,
      threadPostId: flat.threadPostId,
    },
  }));

const postCommentContextSchema = z.union([
  groupedContextSchema,
  flatContextSchema,
]);

export type PostCommentContext = z.infer<typeof groupedContextSchema>;

export const getPostCommentContext = async ({
  postId,
  parentPostId,
  authorProfileId,
}: PostCommentPayload): Promise<PostCommentContext | null> => {
  const [commenter, comment, parent] = await Promise.all([
    db
      .select({ id: profiles.id, type: profiles.type, name: profiles.name })
      .from(profiles)
      .where(eq(profiles.id, authorProfileId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    db
      .select({ content: posts.content })
      .from(posts)
      .where(eq(posts.id, postId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    getPostLocation(parentPostId),
  ]);

  if (!commenter || !comment || !parent) {
    return null;
  }

  return { commenter, commentContent: comment.content ?? '', parent };
};

export const postCommentPostedVerb = defineVerb({
  verb: Events.commentPosted.name,
  load: getPostCommentContext,
  contextSchema: postCommentContextSchema,
  buildActivity: (context, { postId, parentPostId, authorProfileId }) => ({
    actorId: authorProfileId,
    objectType: 'post',
    objectId: postId,
    targetType: 'post',
    targetId: parentPostId,
    snapshot: {
      commenterName: context.commenter.name,
      commentExcerpt: context.commentContent.slice(0, EXCERPT_LENGTH),
      parentExcerpt: context.parent.content.slice(0, EXCERPT_LENGTH),
      parentPostId,
      organizationSlug: context.parent.organization?.slug ?? null,
      decisionSlug: context.parent.decisionSlug,
      threadPostId: context.parent.threadPostId,
    } satisfies PostCommentSnapshot,
  }),
  skip: ({ parent }, { authorProfileId }) =>
    parent.author?.id === authorProfileId
      ? 'Commenter wrote the parent post; no notification'
      : null,
  isSuppressed: ({ postId }) => hasActiveModerationFlag('post', postId),
  resolveRecipients: ({ commenter, parent }) =>
    listPostAudience({ post: parent, actor: commenter }),
  messages: {
    gone: 'Reply context is gone; nothing recorded',
    suppressed: 'Moderation hides the reply; no notification',
    noRecipients: 'No recipients',
  },
});
