import { db } from '@op/db/client';
import {
  EntityType,
  organizations,
  posts,
  postsToOrganizations,
  postsToProfiles,
  profiles,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import {
  listOrganizationProfileRecipients,
  listProfileRecipients,
} from '../email/recipients';
import { hasActiveModerationFlag } from '../moderation/moderationVisibility';
import { defineVerb } from './verbs/types';
import type { PostCommentSnapshot } from './views';

const EXCERPT_LENGTH = 280;

export interface PostCommentPayload {
  postId: string;
  parentPostId: string;
  authorProfileId: string;
  /** The account that posted the reply for its author. */
  posterAuthUserId?: string;
}

const profileRefSchema = z.object({ id: z.string(), type: z.string() });

const postCommentContextSchema = z.object({
  commenter: profileRefSchema.extend({ name: z.string() }),
  commentContent: z.string(),
  parentContent: z.string(),
  parentAuthor: profileRefSchema.nullable(),
  parentOrganization: z
    .object({ profileId: z.string(), slug: z.string() })
    .nullable(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string().nullable().default(null),
  /** The project whose update the reply is on. */
  project: z
    .object({ name: z.string(), slug: z.string() })
    .nullable()
    .default(null),
  threadPostId: z.string(),
});

const rootProfiles = alias(profiles, 'root_profiles');

export type PostCommentContext = z.infer<typeof postCommentContextSchema>;

export const getPostCommentContext = async ({
  postId,
  parentPostId,
  authorProfileId,
}: PostCommentPayload): Promise<PostCommentContext | null> => {
  const [commenter, comment, parent, legacyOrganization, proposal] =
    await Promise.all([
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
      db
        .select({
          content: posts.content,
          rootPostId: posts.rootPostId,
          authorId: profiles.id,
          authorType: profiles.type,
          rootProfileId: rootProfiles.id,
          rootProfileType: rootProfiles.type,
          rootProfileSlug: rootProfiles.slug,
          rootProfileName: rootProfiles.name,
        })
        .from(posts)
        .leftJoin(profiles, eq(profiles.id, posts.profileId))
        .leftJoin(rootProfiles, eq(rootProfiles.id, posts.rootProfileId))
        .where(eq(posts.id, parentPostId))
        .limit(1)
        .then((rows) => rows[0] ?? null),
      db
        .select({ profileId: profiles.id, slug: profiles.slug })
        .from(postsToOrganizations)
        .innerJoin(
          organizations,
          eq(organizations.id, postsToOrganizations.organizationId),
        )
        .innerJoin(profiles, eq(profiles.id, organizations.profileId))
        // A legacy org-feed thread keeps its organization row on the root post;
        // a reply's parent can be a comment, which has none.
        .where(
          eq(
            postsToOrganizations.postId,
            sql`(select coalesce(${posts.rootPostId}, ${posts.id}) from ${posts} where ${posts.id} = ${parentPostId})`,
          ),
        )
        .limit(1)
        .then((rows) => rows[0] ?? null),
      // A reply inherits its parent's profile links, so a proposal comment
      // thread links every post in it to the proposal profile.
      db
        .select({ profileId: profiles.id })
        .from(postsToProfiles)
        .innerJoin(profiles, eq(profiles.id, postsToProfiles.profileId))
        .where(
          and(
            eq(postsToProfiles.postId, parentPostId),
            eq(profiles.type, EntityType.PROPOSAL),
          ),
        )
        .limit(1)
        .then((rows) => rows[0] ?? null),
    ]);

  if (!commenter || !comment || !parent) {
    return null;
  }

  return {
    commenter,
    commentContent: comment.content ?? '',
    parentContent: parent.content ?? '',
    parentAuthor:
      parent.authorId && parent.authorType
        ? { id: parent.authorId, type: parent.authorType }
        : null,
    parentOrganization:
      legacyOrganization ??
      (parent.rootProfileId &&
      parent.rootProfileSlug &&
      parent.rootProfileType === EntityType.ORG
        ? { profileId: parent.rootProfileId, slug: parent.rootProfileSlug }
        : null),
    decisionSlug:
      parent.rootProfileType === EntityType.DECISION
        ? parent.rootProfileSlug
        : null,
    proposalProfileId: proposal?.profileId ?? null,
    project:
      parent.rootProfileType === EntityType.PROJECT &&
      parent.rootProfileName &&
      parent.rootProfileSlug
        ? { name: parent.rootProfileName, slug: parent.rootProfileSlug }
        : null,
    threadPostId: parent.rootPostId ?? parentPostId,
  };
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
      parentExcerpt: context.parentContent.slice(0, EXCERPT_LENGTH),
      parentPostId,
      organizationSlug: context.parentOrganization?.slug ?? null,
      decisionSlug: context.decisionSlug,
      proposalProfileId: context.proposalProfileId,
      projectName: context.project?.name ?? null,
      projectSlug: context.project?.slug ?? null,
      threadPostId: context.threadPostId,
    } satisfies PostCommentSnapshot,
  }),
  skip: ({ parentAuthor }, { authorProfileId }) =>
    parentAuthor?.id === authorProfileId
      ? 'Commenter wrote the parent post; no notification'
      : null,
  isSuppressed: ({ postId }) => hasActiveModerationFlag('post', postId),
  resolveRecipients: async (
    { commenter, parentAuthor, parentOrganization },
    { posterAuthUserId },
  ) => {
    const [candidates, commenterRecipients] = await Promise.all([
      parentAuthor
        ? listProfileRecipients(parentAuthor)
        : parentOrganization
          ? listOrganizationProfileRecipients(parentOrganization.profileId)
          : [],
      listProfileRecipients(commenter),
    ]);
    const commenterIds = new Set(
      commenterRecipients.map(({ authUserId }) => authUserId),
    );
    if (posterAuthUserId) {
      commenterIds.add(posterAuthUserId);
    }

    return candidates
      .filter(({ authUserId }) => !commenterIds.has(authUserId))
      .map(({ authUserId }) => ({
        authUserId,
        category: 'proposalsAndComments' as const,
        actionRequired: false,
      }));
  },
  messages: {
    gone: 'Reply context is gone; nothing recorded',
    suppressed: 'Moderation hides the reply; no notification',
    noRecipients: 'No recipients',
  },
});
