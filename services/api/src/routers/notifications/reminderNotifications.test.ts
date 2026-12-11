import type { RubricTemplateSchema } from '@op/common';
import {
  fanOutToRecipients,
  recordVerbActivity,
  reviewReminderVerb,
} from '@op/common';
import { TestReviewsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, profiles } from '@op/db/schema';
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

async function seedReminderRow(
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) {
  const testData = new TestReviewsDataManager(task.id, onTestFinished);
  const first = await testData.createReviewAssignment({
    title: `Shade Trees ${task.id}`,
  });
  await testData.setRubricTemplate(first.context, rubricTemplate);
  const second = await testData.createReviewAssignment({
    context: first.context,
    reviewer: first.reviewer,
    title: `Riverside Greening ${task.id}`,
  });

  const payload = {
    batchId: randomUUID(),
    processInstanceId: first.context.instance.instance.id,
    phaseId: 'review',
    reviewerProfileId: first.reviewer.profileId,
  };
  const idempotencyKey = randomUUID();
  const recorded = await recordVerbActivity({
    definition: reviewReminderVerb,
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
    recipients: await reviewReminderVerb.resolveRecipients(
      recorded!.context,
      payload,
    ),
  });

  return {
    first,
    second,
    reviewerCaller: await createAuthenticatedCaller(first.reviewer.email),
  };
}

const review = { answers: { impact: 3 }, rationales: {} };

describe('notifications for review reminders', () => {
  it('asks the reviewer to finish their open reviews', async ({
    task,
    onTestFinished,
  }) => {
    const { first, reviewerCaller } = await seedReminderRow(
      task,
      onTestFinished,
    );
    const [decision] = await db
      .select({ slug: profiles.slug })
      .from(profiles)
      .where(eq(profiles.id, first.instance.profileId));

    const { items } = await reviewerCaller.notifications.list({});

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      verb: Events.reviewReminderRequested.name,
      actionRequired: true,
      resolvedAt: null,
      snapshot: { remainingCount: 2 },
      href: `/decisions/${decision!.slug}/current`,
    });
  });

  it('resolves the row when the last open review is submitted', async ({
    task,
    onTestFinished,
  }) => {
    const { first, second, reviewerCaller } = await seedReminderRow(
      task,
      onTestFinished,
    );

    await reviewerCaller.decision.submitReview({
      assignmentId: first.assignment.id,
      reviewData: review,
    });
    const afterFirst = await reviewerCaller.notifications.list({});
    await reviewerCaller.decision.submitReview({
      assignmentId: second.assignment.id,
      reviewData: review,
    });
    const afterSecond = await reviewerCaller.notifications.list({});

    expect(afterFirst.items[0]!.resolvedAt).toBeNull();
    expect(afterSecond.items[0]!.resolvedAt).toEqual(expect.any(String));
  });
});
