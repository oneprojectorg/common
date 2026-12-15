import { TestReviewsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProcessStatus,
  ProposalReviewAssignmentStatus,
  activities,
  processInstances,
} from '@op/db/schema';
import { Events } from '@op/events';
import { eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

import { getReviewReminderKey } from '../src/functions/notifications/reviewReminderKey';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

export const seedReviewReminder = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestReviewsDataManager(task.id, onTestFinished);
  const first = await testData.createReviewAssignment({
    title: `Shade Trees ${task.id}`,
  });
  const { context } = first;
  // The review seed leaves the decision in draft; reminders need it published.
  await db
    .update(processInstances)
    .set({ status: ProcessStatus.PUBLISHED })
    .where(eq(processInstances.id, context.instance.instance.id));
  await testData.createReviewAssignment({
    context,
    reviewer: first.reviewer,
    title: `Riverside Greening ${task.id}`,
  });
  const otherReviewer = await testData.createReviewer(context);
  await testData.createReviewAssignment({
    context,
    reviewer: otherReviewer,
    title: `Bike Lanes ${task.id}`,
  });
  const finishedReviewer = await testData.createReviewer(context);
  await testData.createReviewAssignment({
    context,
    reviewer: finishedReviewer,
    title: `Bus Shelters ${task.id}`,
    status: ProposalReviewAssignmentStatus.COMPLETED,
  });

  const reviewers = [first.reviewer, otherReviewer, finishedReviewer];
  const batchIds: Array<string> = [];
  onTestFinished(async () => {
    const keys = batchIds.flatMap((batchId) =>
      reviewers.map(({ profileId }) =>
        getReviewReminderKey(batchId, profileId),
      ),
    );
    await db.delete(activities).where(inArray(activities.idempotencyKey, keys));
  });

  const makeEvent = ({
    batchId = randomUUID(),
    reviewerProfileIds,
  }: {
    batchId?: string;
    reviewerProfileIds?: Array<string>;
  } = {}) => {
    batchIds.push(batchId);
    return {
      id: randomUUID(),
      name: Events.reviewReminderRequested.name,
      data: {
        batchId,
        processInstanceId: context.instance.instance.id,
        phaseId: 'review',
        ...(reviewerProfileIds && { reviewerProfileIds }),
        message: 'Please finish your reviews.',
      },
    };
  };

  return {
    makeEvent,
    reviewer: first.reviewer,
    otherReviewer,
    finishedReviewer,
  };
};
