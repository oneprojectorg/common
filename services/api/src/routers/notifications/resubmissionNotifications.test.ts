import type { RubricTemplateSchema } from '@op/common';
import {
  fanOutToRecipients,
  recordVerbActivity,
  reviewRevisionSubmittedVerb,
  submitReview,
} from '@op/common';
import {
  TestReviewsDataManager,
  createRevisionRequest,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProposalReviewAssignmentStatus,
  activities,
  profiles,
} from '@op/db/schema';
import { Events } from '@op/events';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { appRouter } from '..';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

const rubricTemplate: RubricTemplateSchema = {
  type: 'object',
  'x-field-order': ['impact'],
  properties: {
    impact: {
      type: 'integer',
      title: 'Impact',
      'x-format': 'dropdown',
      minimum: 1,
      maximum: 3,
      oneOf: [
        { const: 1, title: 'Low' },
        { const: 3, title: 'High' },
      ],
    },
  },
  required: ['impact'],
};

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

async function seedResubmissionRow(
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) {
  const testData = new TestReviewsDataManager(task.id, onTestFinished);
  const created = await testData.createReviewAssignment({
    title: 'Shade Trees',
    status: ProposalReviewAssignmentStatus.AWAITING_AUTHOR_REVISION,
  });
  await testData.setRubricTemplate(created.context, rubricTemplate);
  await createRevisionRequest({
    assignmentId: created.assignment.id,
    requestComment: 'Please add a budget.',
  });
  const authorCaller = await createAuthenticatedCaller(created.author.email);
  await authorCaller.decision.submitProposalRevision({
    proposalId: created.proposal.id,
    note: 'Added the budget.',
  });

  const payload = {
    assignmentId: created.assignment.id,
    proposalId: created.proposal.id,
    sourceProfileId: created.author.profileId,
  };
  const idempotencyKey = randomUUID();
  const recorded = await recordVerbActivity({
    definition: reviewRevisionSubmittedVerb,
    payload,
    idempotencyKey,
  });
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, idempotencyKey));
  });
  await fanOutToRecipients({
    activityId: recorded!.activity.id,
    recipients: await reviewRevisionSubmittedVerb.resolveRecipients(
      recorded!.context,
      payload,
    ),
  });

  const reviewerCaller = await createAuthenticatedCaller(
    created.reviewer.email,
  );

  return { created, reviewerCaller };
}

describe('notifications for resubmitted proposals', () => {
  it('asks the reviewer to review the proposal again', async ({
    task,
    onTestFinished,
  }) => {
    const { created, reviewerCaller } = await seedResubmissionRow(
      task,
      onTestFinished,
    );
    const [decision] = await db
      .select({ slug: profiles.slug })
      .from(profiles)
      .where(eq(profiles.id, created.instance.profileId));

    const { items } = await reviewerCaller.notifications.list({});

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      verb: Events.reviewProposalRevisionSubmitted.name,
      actionRequired: true,
      resolvedAt: null,
      href: `/decisions/${decision!.slug}/reviews/${created.assignment.id}`,
    });
  });

  it('resolves the row when the reviewer submits the review', async ({
    task,
    onTestFinished,
  }) => {
    const { created, reviewerCaller } = await seedResubmissionRow(
      task,
      onTestFinished,
    );

    await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 3 }, rationales: {} },
    });

    const { items } = await reviewerCaller.notifications.list({});
    expect(items).toHaveLength(1);
    expect(items[0]!.resolvedAt).toEqual(expect.any(String));
  });

  it("names the reviewer's bell when the reviewer submits the review", async ({
    task,
    onTestFinished,
  }) => {
    const { created } = await seedResubmissionRow(task, onTestFinished);
    const { data } = await supabaseTestAdminClient.auth.admin.getUserById(
      created.reviewer.authUserId,
    );
    if (!data.user) {
      throw new Error('Seed failed: no auth user for the reviewer');
    }

    const result = await submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 3 }, rationales: {} },
      user: data.user,
    });

    expect(result.resolvedAuthUserIds).toEqual([created.reviewer.authUserId]);
  });
});
