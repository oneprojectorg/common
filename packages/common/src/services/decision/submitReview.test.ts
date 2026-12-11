import {
  TestReviewsDataManager,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';

import { fanOutToRecipients } from '../notifications/fanOutToRecipients';
import { recordVerbActivity } from '../notifications/recordActivity';
import { reviewReminderVerb } from '../notifications/recordReviewReminderActivity';
import * as openAssignments from './reviews/listReviewersWithOpenAssignments';
import { submitReview } from './submitReview';
import type { RubricTemplateSchema } from './types';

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

const reviewData = { answers: { impact: 3 }, rationales: {} };

describe('submitReview', () => {
  it('resolves the reminder when the last two reviews are submitted at once', async ({
    task,
    onTestFinished,
  }) => {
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
    if (!recorded) {
      throw new Error('Seed failed: no reminder activity');
    }
    await fanOutToRecipients({
      activityId: recorded.activity.id,
      recipients: await reviewReminderVerb.resolveRecipients(
        recorded.context,
        payload,
      ),
    });
    const { data } = await supabaseTestAdminClient.auth.admin.getUserById(
      first.reviewer.authUserId,
    );
    if (!data.user) {
      throw new Error('Seed failed: no auth user for the reviewer');
    }
    const user = data.user;

    // Neither transaction commits until both have counted the open reviews.
    const { listReviewersWithOpenAssignments } = openAssignments;
    let counted = 0;
    const spy = vi
      .spyOn(openAssignments, 'listReviewersWithOpenAssignments')
      .mockImplementation(async (input) => {
        const result = await listReviewersWithOpenAssignments(input);
        counted += 1;
        const startedAt = Date.now();
        while (counted < 2 && Date.now() - startedAt < 500) {
          await sleep(20);
        }
        return result;
      });
    onTestFinished(() => spy.mockRestore());

    await Promise.all(
      [first, second].map(({ assignment }) =>
        submitReview({ assignmentId: assignment.id, reviewData, user }),
      ),
    );

    const rows = await db
      .select({ resolvedAt: notifications.resolvedAt })
      .from(notifications)
      .where(eq(notifications.activityId, recorded.activity.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.resolvedAt).not.toBeNull();
  });
});
