import {
  fanOutToRecipients,
  recordVerbActivity,
  reviewRevisionRequestedVerb,
} from '@op/common';
import { TestReviewsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProposalReviewAssignmentStatus,
  activities,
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

describe('notifications for revision requests', () => {
  it('asks the submitter to revise the proposal', async ({
    task,
    onTestFinished,
  }) => {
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

    const [decision] = await db
      .select({ slug: profiles.slug })
      .from(profiles)
      .where(eq(profiles.id, created.instance.profileId));
    const authorCaller = await createAuthenticatedCaller(created.author.email);
    const { items } = await authorCaller.notifications.list({});

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      verb: Events.reviewRevisionRequested.name,
      actionRequired: true,
      snapshot: { requestExcerpt: 'Please add a budget.' },
      href: `/decisions/${decision!.slug}/proposal/${created.proposal.profileId}/edit`,
    });
  });
});
