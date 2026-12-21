import { db } from '@op/db/client';
import {
  EntityType,
  activities,
  notifications,
  profileStatusUpdates,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';

import { hasActiveModerationFlag } from '../moderation/moderationVisibility';
import { ARCHIVED_PROJECT_STATUS } from '../projects/schemas';
import { listProjectFollowerRecipients } from './recordProjectUpdateActivity';
import { defineVerb } from './verbs/types';
import type { ProjectArchivedSnapshot } from './views';

const EXCERPT_LENGTH = 280;

interface ProjectArchivedPayload {
  statusUpdateId: string;
  projectProfileId: string;
  actorAuthUserId: string;
}

const projectArchivedContextSchema = z.object({
  /** The profile the archive names, which also wrote the reason. */
  actor: z.object({ id: z.string(), type: z.string(), name: z.string() }),
  postId: z.string(),
  projectName: z.string(),
  projectSlug: z.string(),
  note: z.string(),
});

type ProjectArchivedContext = z.infer<typeof projectArchivedContextSchema>;

/** Null unless the row is still the project's latest, so a restore before the fan-out notifies nobody. */
export const getProjectArchivedContext = async ({
  statusUpdateId,
  projectProfileId,
}: ProjectArchivedPayload): Promise<ProjectArchivedContext | null> => {
  const [row, latest] = await Promise.all([
    db.query.profileStatusUpdates.findFirst({
      where: { id: statusUpdateId, profileId: projectProfileId },
      columns: { status: true, postId: true },
      with: {
        post: { columns: { content: true } },
        profile: { columns: { type: true, name: true, slug: true } },
        createdByProfile: { columns: { id: true, type: true, name: true } },
      },
    }),
    db
      .select({ id: profileStatusUpdates.id })
      .from(profileStatusUpdates)
      .where(eq(profileStatusUpdates.profileId, projectProfileId))
      .orderBy(
        desc(profileStatusUpdates.createdAt),
        desc(profileStatusUpdates.id),
      )
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  if (
    !row ||
    row.status !== ARCHIVED_PROJECT_STATUS ||
    latest?.id !== statusUpdateId ||
    row.profile.type !== EntityType.PROJECT ||
    !row.postId ||
    !row.post ||
    !row.createdByProfile
  ) {
    return null;
  }

  return {
    actor: row.createdByProfile,
    postId: row.postId,
    projectName: row.profile.name,
    projectSlug: row.profile.slug,
    note: row.post.content,
  };
};

/**
 * Whether the followers already heard about the reason as an update: the
 * update's fan-out ran before the archive was written.
 */
const isReasonAlreadyNotified = async (postId: string): Promise<boolean> => {
  const [row] = await db
    .select({ id: notifications.id })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(
      and(
        eq(activities.verb, Events.projectUpdatePosted.name),
        eq(activities.objectId, postId),
      ),
    )
    .limit(1);

  return row !== undefined;
};

export const projectArchivedVerb = defineVerb({
  verb: Events.projectArchived.name,
  load: getProjectArchivedContext,
  contextSchema: projectArchivedContextSchema,
  buildActivity: (context, { projectProfileId }) => ({
    actorId: context.actor.id,
    objectType: 'post',
    objectId: context.postId,
    targetType: 'profile',
    targetId: projectProfileId,
    snapshot: {
      projectName: context.projectName,
      projectSlug: context.projectSlug,
      noteExcerpt: context.note.slice(0, EXCERPT_LENGTH),
    } satisfies ProjectArchivedSnapshot,
  }),
  isSuppressed: async ({ statusUpdateId }) => {
    const row = await db.query.profileStatusUpdates.findFirst({
      where: { id: statusUpdateId },
      columns: { postId: true },
    });

    if (!row?.postId) {
      return true;
    }

    const [isFlagged, isNotified] = await Promise.all([
      hasActiveModerationFlag('post', row.postId),
      isReasonAlreadyNotified(row.postId),
    ]);

    return isFlagged || isNotified;
  },
  resolveRecipients: async (
    { actor },
    { projectProfileId, actorAuthUserId },
  ) => {
    const recipients = await listProjectFollowerRecipients({
      projectProfileId,
      author: actor,
      posterAuthUserId: actorAuthUserId,
    });

    return recipients.map(({ authUserId }) => ({
      authUserId,
      category: 'thingsYouFollow' as const,
      actionRequired: false,
    }));
  },
  messages: {
    gone: 'Project is no longer archived; nothing recorded',
    suppressed:
      'Moderation hides the reason, or followers heard it as an update; no notification',
    noRecipients: 'No followers to notify',
  },
});
