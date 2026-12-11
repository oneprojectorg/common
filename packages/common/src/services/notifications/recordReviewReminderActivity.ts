import { db } from '@op/db/client';
import { ProcessStatus } from '@op/db/schema';
import { Events } from '@op/events';
import { z } from 'zod';

import { listReviewersWithOpenAssignments } from '../decision/reviews/listReviewersWithOpenAssignments';
import { isInstanceCurrentPhase } from '../decision/utils/instance';
import { listIndividualProfileRecipientsByProfileId } from '../email/recipients';
import { defineVerb } from './verbs/types';
import type { ReviewReminderSnapshot } from './views';

export interface ReviewReminderPayload {
  batchId: string;
  processInstanceId: string;
  phaseId: string;
  reviewerProfileId: string;
}

const reviewReminderContextSchema = z.object({
  isOpen: z.boolean(),
  processName: z.string(),
  decisionSlug: z.string().nullable(),
  remainingCount: z.number().int(),
});

type ReviewReminderContext = z.infer<typeof reviewReminderContextSchema>;

const getReviewReminderContext = async ({
  processInstanceId,
  phaseId,
  reviewerProfileId,
}: ReviewReminderPayload): Promise<ReviewReminderContext | null> => {
  const [instance, [reviewer]] = await Promise.all([
    db.query.processInstances.findFirst({
      where: { id: processInstanceId },
      with: { profile: true },
    }),
    listReviewersWithOpenAssignments({
      processInstanceId,
      phaseId,
      reviewerProfileIds: [reviewerProfileId],
    }),
  ]);

  if (!instance) {
    return null;
  }

  return {
    isOpen:
      instance.status === ProcessStatus.PUBLISHED &&
      instance.deletedAt === null &&
      isInstanceCurrentPhase(instance, phaseId),
    processName: instance.name,
    decisionSlug: instance.profile?.slug ?? null,
    remainingCount: reviewer?.remainingCount ?? 0,
  };
};

export const reviewReminderVerb = defineVerb({
  verb: Events.reviewReminderRequested.name,
  load: getReviewReminderContext,
  contextSchema: reviewReminderContextSchema,
  buildActivity: (context, { processInstanceId, reviewerProfileId }) => ({
    actorId: null,
    objectType: 'reviewer',
    objectId: reviewerProfileId,
    targetType: 'processInstance',
    targetId: processInstanceId,
    snapshot: {
      processName: context.processName,
      decisionSlug: context.decisionSlug,
      remainingCount: context.remainingCount,
    } satisfies ReviewReminderSnapshot,
  }),
  // The phase can end, or the reviewer can finish, before the relay runs.
  skip: ({ isOpen, remainingCount }) => {
    if (!isOpen) {
      return 'Decision is not in this review phase; no notification';
    }
    return remainingCount === 0
      ? 'Reviewer has nothing open; no notification'
      : null;
  },
  resolveRecipients: async (_context, { reviewerProfileId }) => {
    const byProfileId = await listIndividualProfileRecipientsByProfileId([
      reviewerProfileId,
    ]);
    return (byProfileId.get(reviewerProfileId) ?? []).map(({ authUserId }) => ({
      authUserId,
      category: 'processUpdates' as const,
      actionRequired: true,
    }));
  },
  messages: {
    gone: 'Decision is gone; nothing recorded',
    suppressed: 'Reminder is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});
