import { db } from '@op/db/client';
import {
  ProcessStatus,
  posts,
  processInstances,
  profiles,
} from '@op/db/schema';
import { Events } from '@op/events';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { listProcessParticipants } from '../decision/listProcessParticipants';
import { listProfileRecipients } from '../email/recipients';
import { hasActiveModerationFlag } from '../moderation/moderationVisibility';
import { profileRefSchema } from './postAudience';
import { defineVerb } from './verbs/types';
import type { DecisionUpdateSnapshot } from './views';

const EXCERPT_LENGTH = 280;

type DecisionUpdatePayload = z.infer<typeof Events.decisionUpdatePosted.schema>;

const decisionUpdateContextSchema = z.object({
  author: profileRefSchema.extend({ name: z.string() }),
  updateContent: z.string(),
  processInstanceId: z.string(),
  processName: z.string(),
  processStatus: z.string().nullable(),
  decisionSlug: z.string(),
});

type DecisionUpdateContext = z.infer<typeof decisionUpdateContextSchema>;

const getDecisionUpdateContext = async ({
  postId,
  targetProfileId,
  authorProfileId,
}: DecisionUpdatePayload): Promise<DecisionUpdateContext | null> => {
  const [author, post, decision] = await Promise.all([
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
        slug: profiles.slug,
        processInstanceId: processInstances.id,
        processName: processInstances.name,
        processStatus: processInstances.status,
      })
      .from(profiles)
      .innerJoin(processInstances, eq(processInstances.profileId, profiles.id))
      .where(eq(profiles.id, targetProfileId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  if (!author || !post || !decision) {
    return null;
  }

  return {
    author,
    updateContent: post.content ?? '',
    processInstanceId: decision.processInstanceId,
    processName: decision.processName,
    processStatus: decision.processStatus,
    decisionSlug: decision.slug,
  };
};

export const decisionUpdatePostedVerb = defineVerb({
  verb: Events.decisionUpdatePosted.name,
  load: getDecisionUpdateContext,
  contextSchema: decisionUpdateContextSchema,
  buildActivity: (context, { postId, targetProfileId, authorProfileId }) => ({
    actorId: authorProfileId,
    objectType: 'post',
    objectId: postId,
    targetType: 'decision',
    targetId: targetProfileId,
    snapshot: {
      authorName: context.author.name,
      updateExcerpt: context.updateContent.slice(0, EXCERPT_LENGTH),
      processName: context.processName,
      decisionSlug: context.decisionSlug,
    } satisfies DecisionUpdateSnapshot,
  }),
  skip: ({ processStatus }) =>
    processStatus === ProcessStatus.DRAFT
      ? 'Decision is a draft; no notification'
      : null,
  isSuppressed: ({ postId }) => hasActiveModerationFlag('post', postId),
  resolveRecipients: async ({ author, processInstanceId }) => {
    const [participants, authorRecipients] = await Promise.all([
      listProcessParticipants({ processInstanceId }),
      listProfileRecipients(author),
    ]);
    const authorIds = new Set(
      authorRecipients.map(({ authUserId }) => authUserId),
    );

    return participants
      .filter(({ authUserId }) => !authorIds.has(authUserId))
      .map(({ authUserId }) => ({
        authUserId,
        category: 'processUpdates' as const,
        actionRequired: false,
      }));
  },
  messages: {
    gone: 'Update or decision is gone; nothing recorded',
    suppressed: 'Moderation hides the update; no notification',
    noRecipients: 'No recipients',
  },
});
