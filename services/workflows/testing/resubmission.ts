import { submitProposalRevision } from '@op/common';
import {
  TestReviewsDataManager,
  createReviewAssignment,
  createRevisionRequest,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProposalReviewAssignmentStatus,
  activities,
  eventOutbox,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';

import { deriveIdempotencyKey } from '../src/functions/notifications/deriveIdempotencyKey';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

export const seedResubmission = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestReviewsDataManager(task.id, onTestFinished);
  const created = await testData.createReviewAssignment({
    title: `Shade Trees ${task.id}`,
    status: ProposalReviewAssignmentStatus.AWAITING_AUTHOR_REVISION,
  });
  const secondReviewer = await testData.createReviewer(created.context);
  const secondAssignment = await createReviewAssignment({
    processInstanceId: created.context.instance.instance.id,
    proposalId: created.proposal.id,
    reviewerProfileId: secondReviewer.profileId,
    status: ProposalReviewAssignmentStatus.AWAITING_AUTHOR_REVISION,
  });
  const bystander = await testData.createReviewer(created.context);
  await createReviewAssignment({
    processInstanceId: created.context.instance.instance.id,
    proposalId: created.proposal.id,
    reviewerProfileId: bystander.profileId,
    status: ProposalReviewAssignmentStatus.IN_PROGRESS,
  });
  await createRevisionRequest({
    assignmentId: created.assignment.id,
    requestComment: 'Please add a budget.',
  });
  await createRevisionRequest({
    assignmentId: secondAssignment.id,
    requestComment: 'Please name the partners.',
  });

  const { data } = await supabaseTestAdminClient.auth.admin.getUserById(
    created.author.authUserId,
  );
  if (!data.user) {
    throw new Error('Seed failed: no auth user for the author');
  }
  await submitProposalRevision({
    proposalId: created.proposal.id,
    note: 'Added the budget and the partners.',
    user: data.user,
  });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.reviewProposalRevisionSubmitted.name),
        sql`${eventOutbox.payload}->>'proposalId' = ${created.proposal.id}`,
      ),
    );
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the resubmission');
  }
  const assignmentIds = [created.assignment.id, secondAssignment.id];
  onTestFinished(async () => {
    for (const assignmentId of assignmentIds) {
      await db
        .delete(activities)
        .where(
          eq(
            activities.idempotencyKey,
            deriveIdempotencyKey(outboxRow.id, assignmentId),
          ),
        );
    }
  });

  return {
    event: {
      id: outboxRow.id,
      name: Events.reviewProposalRevisionSubmitted.name,
      data: Events.reviewProposalRevisionSubmitted.schema.parse(
        outboxRow.payload,
      ),
    },
    firstAssignmentId: created.assignment.id,
    assignmentIds,
    reviewers: [created.reviewer, secondReviewer],
    bystander,
    author: created.author,
  };
};
