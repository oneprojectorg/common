import { cancelRevisionRequest, requestRevision } from '@op/common';
import {
  TestReviewsDataManager,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProposalReviewAssignmentStatus,
  activities,
  eventOutbox,
} from '@op/db/schema';
import { Events } from '@op/events';
import { eq, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

const getAuthUser = async (authUserId: string) => {
  const { data } =
    await supabaseTestAdminClient.auth.admin.getUserById(authUserId);
  if (!data.user) {
    throw new Error('Seed failed: no auth user');
  }
  return data.user;
};

export const seedRevisionRequest = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestReviewsDataManager(task.id, onTestFinished);
  const created = await testData.createReviewAssignment({
    title: `Shade Trees ${task.id}`,
    status: ProposalReviewAssignmentStatus.IN_PROGRESS,
  });
  const reviewer = await getAuthUser(created.reviewer.authUserId);
  const request = await requestRevision({
    assignmentId: created.assignment.id,
    requestComment: 'Please add a budget.',
    user: reviewer,
  });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(sql`${eventOutbox.payload}->>'revisionRequestId' = ${request.id}`);
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the revision request');
  }
  const event = {
    id: outboxRow.id,
    name: Events.reviewRevisionRequested.name,
    data: Events.reviewRevisionRequested.schema.parse(outboxRow.payload),
  };
  onTestFinished(async () => {
    await db.delete(activities).where(eq(activities.idempotencyKey, event.id));
  });

  const cancel = () =>
    cancelRevisionRequest({
      assignmentId: created.assignment.id,
      revisionRequestId: request.id,
      user: reviewer,
    });

  return { event, author: created.author, reviewer: created.reviewer, cancel };
};
