import { db } from '@op/db/client';
import {
  EntityType,
  organizations,
  posts,
  postsToOrganizations,
  postsToProfiles,
  profiles,
} from '@op/db/schema';
import { and, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import {
  listOrganizationProfileRecipients,
  listProfileRecipients,
} from '../email/recipients';
import type { VerbRecipient } from './verbs/types';

export const profileRefSchema = z.object({ id: z.string(), type: z.string() });

export const postLocationSchema = z.object({
  content: z.string(),
  author: profileRefSchema.nullable(),
  organization: z
    .object({ profileId: z.string(), slug: z.string() })
    .nullable(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string().nullable(),
  threadPostId: z.string(),
});

export type PostLocation = z.infer<typeof postLocationSchema>;

const rootProfiles = alias(profiles, 'root_profiles');
const linkedProfiles = alias(profiles, 'linked_profiles');

export const getPostLocation = async (
  postId: string,
): Promise<PostLocation | null> => {
  const [post, legacyOrganization, proposal] = await Promise.all([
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
      .where(eq(posts.id, postId))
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
      // a comment in the thread has none.
      .where(
        eq(
          postsToOrganizations.postId,
          sql`(select coalesce(${posts.rootPostId}, ${posts.id}) from ${posts} where ${posts.id} = ${postId})`,
        ),
      )
      .limit(1)
      .then((rows) => rows[0] ?? null),
    db
      .select({ profileId: linkedProfiles.id })
      .from(postsToProfiles)
      .innerJoin(
        linkedProfiles,
        and(
          eq(linkedProfiles.id, postsToProfiles.profileId),
          eq(linkedProfiles.type, EntityType.PROPOSAL),
        ),
      )
      .where(eq(postsToProfiles.postId, postId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  if (!post) {
    return null;
  }

  return {
    content: post.content ?? '',
    author:
      post.authorId && post.authorType
        ? { id: post.authorId, type: post.authorType }
        : null,
    organization:
      legacyOrganization ??
      (post.rootProfileId &&
      post.rootProfileSlug &&
      post.rootProfileType === EntityType.ORG
        ? { profileId: post.rootProfileId, slug: post.rootProfileSlug }
        : null),
    decisionSlug:
      post.rootProfileType === EntityType.DECISION
        ? post.rootProfileSlug
        : null,
    proposalProfileId: proposal?.profileId ?? null,
    threadPostId: post.rootPostId ?? postId,
  };
};

// The post's author hears about it; an organization post with no author goes
// to the organization's admins. The actor never hears about their own action.
export const listPostAudience = async ({
  post,
  actor,
}: {
  post: Pick<PostLocation, 'author' | 'organization'>;
  actor: z.infer<typeof profileRefSchema>;
}): Promise<Array<VerbRecipient>> => {
  const [candidates, actorRecipients] = await Promise.all([
    post.author
      ? listProfileRecipients(post.author)
      : post.organization
        ? listOrganizationProfileRecipients(post.organization.profileId)
        : [],
    listProfileRecipients(actor),
  ]);
  const actorIds = new Set(actorRecipients.map(({ authUserId }) => authUserId));

  return candidates
    .filter(({ authUserId }) => !actorIds.has(authUserId))
    .map(({ authUserId }) => ({
      authUserId,
      category: 'proposalsAndComments' as const,
      actionRequired: false,
    }));
};
