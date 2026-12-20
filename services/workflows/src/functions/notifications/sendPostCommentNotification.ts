import {
  filterByNotificationPreference,
  listOrganizationProfileRecipients,
  listProfileRecipients,
} from '@op/common';
import { getProjectPath, selectEmailRecipients } from '@op/common/client';
import { OPURLConfig } from '@op/core';
import { db } from '@op/db/client';
import {
  EntityType,
  organizations,
  posts,
  postsToOrganizations,
  profiles,
} from '@op/db/schema';
import { CommentNotificationEmail, OPBatchSend } from '@op/emails';
import { Events, inngest } from '@op/events';
import { eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { clipCommentContext } from './commentContext';

const key = 'event.data.authorProfileId + "-" + event.data.parentPostId';
const { commentPosted } = Events;
const rootProfiles = alias(profiles, 'root_profiles');

export const sendPostCommentNotification = inngest.createFunction(
  {
    id: 'sendPostCommentNotification',
    debounce: {
      key,
      period: '1m',
      timeout: '5m',
    },
  },
  { event: commentPosted.name },
  async ({ event, step }) => {
    const { postId, parentPostId, authorProfileId, posterAuthUserId } =
      commentPosted.schema.parse(event.data);

    // Resolve parent post + recipient (author of the parent) and the
    // commenter in parallel. The parent's content is what we render as
    // the email's "post" body; the comment's content is the new post.
    const [parent, commenter, comment, parentOrgLink] = await Promise.all([
      step.run('get-parent-post', async () => {
        const [row] = await db
          .select({
            postContent: posts.content,
            recipientId: profiles.id,
            recipientType: profiles.type,
            recipientName: profiles.name,
            recipientSlug: profiles.slug,
            rootProfileType: rootProfiles.type,
            rootProfileSlug: rootProfiles.slug,
          })
          .from(posts)
          .leftJoin(profiles, eq(profiles.id, posts.profileId))
          .leftJoin(rootProfiles, eq(rootProfiles.id, posts.rootProfileId))
          .where(eq(posts.id, parentPostId))
          .limit(1);
        if (!row) {
          return null;
        }
        const { rootProfileType, rootProfileSlug, ...parentPost } = row;
        return {
          ...parentPost,
          projectSlug:
            rootProfileType === EntityType.PROJECT ? rootProfileSlug : null,
        };
      }),
      step.run('get-commenter', async () => {
        const [row] = await db
          .select({ name: profiles.name })
          .from(profiles)
          .where(eq(profiles.id, authorProfileId))
          .limit(1);
        return row ?? null;
      }),
      step.run('get-comment', async () => {
        const [row] = await db
          .select({ content: posts.content })
          .from(posts)
          .where(eq(posts.id, postId))
          .limit(1);
        return row ?? null;
      }),
      step.run('get-parent-org-link', async () => {
        const [row] = await db
          .select({
            orgProfileId: profiles.id,
            orgProfileName: profiles.name,
            orgProfileSlug: profiles.slug,
          })
          .from(postsToOrganizations)
          .innerJoin(
            organizations,
            eq(organizations.id, postsToOrganizations.organizationId),
          )
          .innerJoin(profiles, eq(profiles.id, organizations.profileId))
          .where(eq(postsToOrganizations.postId, parentPostId))
          .limit(1);
        return row ?? null;
      }),
    ]);

    if (!parent || !commenter || !comment) {
      return;
    }

    // Don't notify the user about comments on their own post.
    if (parent.recipientId === authorProfileId) {
      return;
    }

    // Org-feed posts written before posts carried an author profile have
    // `profileId` null; the linked organization owns them.
    const recipients = selectEmailRecipients(
      await step.run('get-recipients', async () => {
        const candidates =
          parent.recipientId && parent.recipientType
            ? await listProfileRecipients({
                id: parent.recipientId,
                type: parent.recipientType,
              })
            : parentOrgLink
              ? await listOrganizationProfileRecipients(
                  parentOrgLink.orgProfileId,
                )
              : [];
        return filterByNotificationPreference({
          // A person who replies as an organization hears nothing of it.
          recipients: candidates.filter(
            ({ authUserId }) => authUserId !== posterAuthUserId,
          ),
          category: 'proposalsAndComments',
          channel: 'email',
        });
      }),
    );

    if (recipients.length === 0) {
      return;
    }

    const contextName = clipCommentContext(parent.postContent);

    // Prefer org context for the URL/postedIn field when the parent post is
    // org-attached; otherwise fall back to the recipient (author) profile.
    const linkedProfileSlug =
      parentOrgLink?.orgProfileSlug ?? parent.recipientSlug;
    const postedIn =
      parentOrgLink?.orgProfileName ?? parent.recipientName ?? undefined;

    const baseUrl = OPURLConfig('APP').ENV_URL;
    // A reply on a project update links to the project page, as its bell row does.
    const contentUrl = parent.projectSlug
      ? `${baseUrl}${getProjectPath({ projectSlug: parent.projectSlug })}`
      : `${baseUrl}/profile/${linkedProfileSlug}/posts/${parentPostId}`;

    const result = await step.run('send-email', async () => {
      const { errors } = await OPBatchSend(
        recipients.map((to) => ({
          to,
          from: `${commenter.name} via Common`,
          subject: CommentNotificationEmail.subject(commenter.name, 'post'),
          component: () =>
            CommentNotificationEmail({
              commenterName: commenter.name,
              postContent: parent.postContent,
              commentContent: comment.content,
              postUrl: contentUrl,
              recipientName:
                parent.recipientName ??
                parentOrgLink?.orgProfileName ??
                undefined,
              contentType: 'post',
              contextName,
              postedIn,
            }),
        })),
      );

      if (errors.length > 0) {
        throw new Error(`Email send failed: ${JSON.stringify(errors)}`);
      }

      return { sent: recipients.length };
    });

    return {
      message: `${result.sent} post comment notification(s) sent`,
    };
  },
);
