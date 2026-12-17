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
  getProposalPseudonyms,
  proposalPseudonymKey,
} from '../decision/getProcessPseudonymIndex';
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
}

const profileRefSchema = z.object({ id: z.string(), type: z.string() });

const postCommentContextSchema = z.object({
  commenter: profileRefSchema.extend({ name: z.string() }),
  commenterParticipantNumber: z.number().int().nullable().default(null),
  commentContent: z.string(),
  parentContent: z.string(),
  parentAuthor: profileRefSchema.nullable(),
  parentOrganization: z
    .object({ profileId: z.string(), slug: z.string() })
    .nullable(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string().nullable().default(null),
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

  const proposalProfileId = proposal?.profileId ?? null;
  const pseudonyms = proposalProfileId
    ? await getProposalPseudonyms({
        pairs: [{ proposalProfileId, profileId: commenter.id }],
      })
    : new Map<string, number>();
  const commenterParticipantNumber = proposalProfileId
    ? (pseudonyms.get(proposalPseudonymKey(proposalProfileId, commenter.id)) ??
      null)
    : null;

  return {
    commenter:
      commenterParticipantNumber === null
        ? commenter
        : { ...commenter, name: '' },
    commenterParticipantNumber,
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
    proposalProfileId,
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
      participantNumber: context.commenterParticipantNumber,
      commentExcerpt: context.commentContent.slice(0, EXCERPT_LENGTH),
      parentExcerpt: context.parentContent.slice(0, EXCERPT_LENGTH),
      parentPostId,
      organizationSlug: context.parentOrganization?.slug ?? null,
      decisionSlug: context.decisionSlug,
      proposalProfileId: context.proposalProfileId,
      threadPostId: context.threadPostId,
    } satisfies PostCommentSnapshot,
  }),
  skip: ({ parentAuthor }, { authorProfileId }) =>
    parentAuthor?.id === authorProfileId
      ? 'Commenter wrote the parent post; no notification'
      : null,
  isSuppressed: ({ postId }) => hasActiveModerationFlag('post', postId),
  resolveRecipients: async ({
    commenter,
    parentAuthor,
    parentOrganization,
  }) => {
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
