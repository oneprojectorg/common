import { db } from '@op/db/client';
import {
  EntityType,
  ProfileRelationshipType,
  posts,
  profileRelationships,
  profiles,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import {
  type EmailRecipient,
  listIndividualProfileRecipientsByProfileId,
  listOrganizationProfileRecipients,
  listProfileRecipients,
} from '../email/recipients';
import { hasActiveModerationFlag } from '../moderation/moderationVisibility';
import { ARCHIVED_PROJECT_STATUS } from '../projects/schemas';
import { getNetworkMembership } from '../user';
import { defineVerb } from './verbs/types';
import type { ProjectUpdateSnapshot } from './views';

const EXCERPT_LENGTH = 280;

interface ProjectUpdatePayload {
  postId: string;
  projectProfileId: string;
  authorProfileId: string;
  posterAuthUserId?: string;
}

const projectUpdateContextSchema = z.object({
  author: z.object({ id: z.string(), type: z.string(), name: z.string() }),
  projectName: z.string(),
  projectSlug: z.string(),
  updateContent: z.string(),
});

type ProjectUpdateContext = z.infer<typeof projectUpdateContextSchema>;

export const getProjectUpdateContext = async ({
  postId,
  projectProfileId,
  authorProfileId,
}: ProjectUpdatePayload): Promise<ProjectUpdateContext | null> => {
  const [author, update, project] = await Promise.all([
    db
      .select({ id: profiles.id, type: profiles.type, name: profiles.name })
      .from(profiles)
      .where(eq(profiles.id, authorProfileId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    db
      .select({ content: posts.content, parentPostId: posts.parentPostId })
      .from(posts)
      .where(eq(posts.id, postId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    db
      .select({ type: profiles.type, name: profiles.name, slug: profiles.slug })
      .from(profiles)
      .where(eq(profiles.id, projectProfileId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  if (
    !author ||
    !update ||
    update.parentPostId ||
    project?.type !== EntityType.PROJECT
  ) {
    return null;
  }

  return {
    author,
    projectName: project.name,
    projectSlug: project.slug,
    updateContent: update.content ?? '',
  };
};

/**
 * The accounts that hear about an update on a project: every person who
 * follows it and the Admins of every organization that follows it, inside the
 * walled garden, without the author's own accounts and the account that posted.
 */
export const listProjectFollowerRecipients = async ({
  projectProfileId,
  author,
  posterAuthUserId,
}: {
  projectProfileId: string;
  author: { id: string; type: string };
  /** The account that posted the update for its author. */
  posterAuthUserId?: string;
}): Promise<Array<EmailRecipient>> => {
  const [followers, authorRecipients] = await Promise.all([
    db
      .select({ id: profiles.id, type: profiles.type })
      .from(profileRelationships)
      .innerJoin(
        profiles,
        eq(profiles.id, profileRelationships.sourceProfileId),
      )
      .where(
        and(
          eq(profileRelationships.targetProfileId, projectProfileId),
          eq(
            profileRelationships.relationshipType,
            ProfileRelationshipType.FOLLOWING,
          ),
          sql`${profileRelationships.pending} is not true`,
        ),
      ),
    listProfileRecipients(author),
  ]);

  const personProfileIds = followers
    .filter(
      ({ type }) => type === EntityType.INDIVIDUAL || type === EntityType.USER,
    )
    .map(({ id }) => id);
  const organizationProfileIds = followers
    .filter(({ type }) => type === EntityType.ORG)
    .map(({ id }) => id);

  const [personRecipients, organizationRecipients] = await Promise.all([
    listIndividualProfileRecipientsByProfileId(personProfileIds),
    Promise.all(organizationProfileIds.map(listOrganizationProfileRecipients)),
  ]);

  const authorIds = new Set(
    authorRecipients.map(({ authUserId }) => authUserId),
  );
  if (posterAuthUserId) {
    authorIds.add(posterAuthUserId);
  }
  const candidates = new Map<string, EmailRecipient>();
  for (const recipient of [
    ...[...personRecipients.values()].flat(),
    ...organizationRecipients.flat(),
  ]) {
    if (!authorIds.has(recipient.authUserId)) {
      candidates.set(recipient.authUserId, recipient);
    }
  }

  const insideWalledGarden = await Promise.all(
    [...candidates.values()].map(async (recipient) =>
      (await getNetworkMembership(recipient.email)) ? recipient : null,
    ),
  );

  return insideWalledGarden.filter((recipient) => recipient !== null);
};

export const projectUpdatePostedVerb = defineVerb({
  verb: Events.projectUpdatePosted.name,
  load: getProjectUpdateContext,
  contextSchema: projectUpdateContextSchema,
  buildActivity: (context, { postId, projectProfileId, authorProfileId }) => ({
    actorId: authorProfileId,
    objectType: 'post',
    objectId: postId,
    targetType: 'profile',
    targetId: projectProfileId,
    snapshot: {
      authorName: context.author.name,
      projectName: context.projectName,
      projectSlug: context.projectSlug,
      updateExcerpt: context.updateContent.slice(0, EXCERPT_LENGTH),
    } satisfies ProjectUpdateSnapshot,
  }),
  // An archive's reason reaches the followers as the archive notification.
  isSuppressed: async ({ postId }) =>
    (await hasActiveModerationFlag('post', postId)) ||
    (await isArchiveReason(postId)),
  resolveRecipients: async (
    { author },
    { projectProfileId, posterAuthUserId },
  ) => {
    const recipients = await listProjectFollowerRecipients({
      projectProfileId,
      author,
      posterAuthUserId,
    });

    return recipients.map(({ authUserId }) => ({
      authUserId,
      category: 'thingsYouFollow' as const,
      actionRequired: false,
    }));
  },
  messages: {
    gone: 'Project update is gone; nothing recorded',
    suppressed:
      'Moderation hides the update, or it is the reason of an archive; no notification',
    noRecipients: 'No followers to notify',
  },
});

const isArchiveReason = async (postId: string): Promise<boolean> => {
  const row = await db.query.profileStatusUpdates.findFirst({
    where: { postId, status: ARCHIVED_PROJECT_STATUS },
    columns: { id: true },
  });

  return row !== undefined;
};
