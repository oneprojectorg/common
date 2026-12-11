import { db } from '@op/db/client';
import {
  ProcessStatus,
  processInstances,
  proposalReviewAssignments,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import { reviewerQueuePredicate } from '../decision/reviews/assignmentEligibility';
import { listReviewersWithOpenAssignments } from '../decision/reviews/listReviewersWithOpenAssignments';
import { openAssignmentFilter } from '../decision/reviews/phaseReviewerRollup';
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

const NOTHING_OPEN = 'Reviewer has nothing open; no notification';
const PHASE_CLOSED = 'Decision is not in this review phase; no notification';

const isReviewPhaseOpen = (
  instance: {
    status: string | null;
    deletedAt: string | null;
    currentStateId: string | null;
  },
  phaseId: string,
) =>
  instance.status === ProcessStatus.PUBLISHED &&
  instance.deletedAt === null &&
  isInstanceCurrentPhase(instance, phaseId);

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
    isOpen: isReviewPhaseOpen(instance, phaseId),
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
      return PHASE_CLOSED;
    }
    return remainingCount === 0 ? NOTHING_OPEN : null;
  },
  getClosedReason: async ({
    payload: { processInstanceId, phaseId, reviewerProfileId },
    db: tx,
  }) => {
    // advancePhase locks this row FOR UPDATE, so a phase move either commits
    // before this read or waits until the reminder is inserted.
    const [instance] = await tx
      .select({
        status: processInstances.status,
        deletedAt: processInstances.deletedAt,
        currentStateId: processInstances.currentStateId,
      })
      .from(processInstances)
      .where(eq(processInstances.id, processInstanceId))
      .for('share');
    if (!instance || !isReviewPhaseOpen(instance, phaseId)) {
      return PHASE_CLOSED;
    }
    const open = await tx
      .select({ id: proposalReviewAssignments.id })
      .from(proposalReviewAssignments)
      .where(
        and(
          reviewerQueuePredicate(proposalReviewAssignments, {
            processInstanceId,
            phaseId,
            reviewerProfileId,
          }),
          openAssignmentFilter(),
        ),
      )
      .orderBy(asc(proposalReviewAssignments.id))
      .for('no key update');
    return open.length === 0 ? NOTHING_OPEN : null;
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
