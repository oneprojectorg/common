import {
  cancelRevisionRequest,
  fanOutToRecipients,
  recordVerbActivity,
  reviewRevisionRequestedVerb,
  submitProposalRevision,
} from '@op/common';
import {
  TestReviewsDataManager,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProposalReviewAssignmentStatus,
  activities,
  notifications,
  profiles,
} from '@op/db/schema';
import { Events } from '@op/events';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { appRouter } from '..';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

async function seedRevisionRequestRow(
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) {
  const testData = new TestReviewsDataManager(task.id, onTestFinished);
  const created = await testData.createReviewAssignment({
    title: 'Shade Trees',
    status: ProposalReviewAssignmentStatus.IN_PROGRESS,
  });
  const reviewerCaller = await createAuthenticatedCaller(
    created.reviewer.email,
  );
  const request = await reviewerCaller.decision.requestRevision({
    assignmentId: created.assignment.id,
    requestComment: 'Please add a budget.',
  });

  const payload = {
    assignmentId: created.assignment.id,
    revisionRequestId: request.id,
    sourceProfileId: created.reviewer.profileId,
  };
  const recorded = await recordVerbActivity({
    definition: reviewRevisionRequestedVerb,
    payload,
    idempotencyKey: request.id,
  });
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, request.id));
  });
  await fanOutToRecipients({
    activityId: recorded!.activity.id,
    recipients: await reviewRevisionRequestedVerb.resolveRecipients(
      recorded!.context,
      payload,
    ),
  });

  const authorCaller = await createAuthenticatedCaller(created.author.email);

  return { created, request, reviewerCaller, authorCaller };
}

const getAuthUser = async (authUserId: string) => {
  const { data } =
    await supabaseTestAdminClient.auth.admin.getUserById(authUserId);
  if (!data.user) {
    throw new Error('Seed failed: no auth user');
  }
  return data.user;
};

describe('notifications for revision requests', () => {
  it('asks the submitter to revise the proposal', async ({
    task,
    onTestFinished,
  }) => {
    const { created, authorCaller } = await seedRevisionRequestRow(
      task,
      onTestFinished,
    );
    const [decision] = await db
      .select({ slug: profiles.slug })
      .from(profiles)
      .where(eq(profiles.id, created.instance.profileId));

    const { items } = await authorCaller.notifications.list({});

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      verb: Events.reviewRevisionRequested.name,
      actionRequired: true,
      resolvedAt: null,
      snapshot: { requestExcerpt: 'Please add a budget.' },
      href: `/decisions/${decision!.slug}/proposal/${created.proposal.profileId}/edit`,
    });
  });

  it('resolves and reads the row when the author resubmits', async ({
    task,
    onTestFinished,
  }) => {
    const { created, authorCaller } = await seedRevisionRequestRow(
      task,
      onTestFinished,
    );

    await authorCaller.decision.submitProposalRevision({
      proposalId: created.proposal.id,
      note: 'Added the budget.',
    });

    const { items } = await authorCaller.notifications.list({});
    expect(items).toHaveLength(1);
    expect(items[0]!.resolvedAt).toEqual(expect.any(String));
    expect(items[0]!.readAt).toEqual(expect.any(String));
    await expect(authorCaller.notifications.unreadCount()).resolves.toEqual({
      count: 0,
    });
  });

  it('removes the row when the reviewer cancels the request', async ({
    task,
    onTestFinished,
  }) => {
    const { created, request, reviewerCaller, authorCaller } =
      await seedRevisionRequestRow(task, onTestFinished);

    await reviewerCaller.decision.cancelRevisionRequest({
      assignmentId: created.assignment.id,
      revisionRequestId: request.id,
    });

    const { items } = await authorCaller.notifications.list({});
    expect(items).toEqual([]);
    const rows = await db
      .select({ resolvedAt: notifications.resolvedAt })
      .from(notifications)
      .innerJoin(activities, eq(notifications.activityId, activities.id))
      .where(eq(activities.idempotencyKey, request.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.resolvedAt).not.toBeNull();
  });

  it("names the author's bell when the author resubmits", async ({
    task,
    onTestFinished,
  }) => {
    const { created } = await seedRevisionRequestRow(task, onTestFinished);

    const result = await submitProposalRevision({
      proposalId: created.proposal.id,
      note: 'Added the budget.',
      user: await getAuthUser(created.author.authUserId),
    });

    expect(result.resolvedAuthUserIds).toEqual([created.author.authUserId]);
  });

  it("names the author's bell, not the reviewer's, when the reviewer cancels", async ({
    task,
    onTestFinished,
  }) => {
    const { created, request } = await seedRevisionRequestRow(
      task,
      onTestFinished,
    );

    const result = await cancelRevisionRequest({
      assignmentId: created.assignment.id,
      revisionRequestId: request.id,
      user: await getAuthUser(created.reviewer.authUserId),
    });

    expect(result.resolvedAuthUserIds).toEqual([created.author.authUserId]);
  });
});
