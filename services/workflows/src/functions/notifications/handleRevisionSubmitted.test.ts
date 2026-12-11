import { InngestTestEngine } from '@inngest/test';
import { recordVerbActivity, reviewRevisionSubmittedVerb } from '@op/common';
import { db } from '@op/db/client';
import {
  ProposalReviewAssignmentStatus,
  activities,
  notifications,
  proposalReviewAssignments,
} from '@op/db/schema';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { seedResubmission } from '../../../testing/resubmission';
import { deriveIdempotencyKey } from './deriveIdempotencyKey';
import { handleRevisionSubmitted } from './handleRevisionSubmitted';

const run = (event: Awaited<ReturnType<typeof seedResubmission>>['event']) =>
  new InngestTestEngine({ function: handleRevisionSubmitted }).execute({
    events: [event],
  });

const rowsFor = (authUserId: string) =>
  db
    .select({
      actionRequired: notifications.actionRequired,
      objectId: activities.objectId,
    })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        eq(activities.verb, 'review/proposal-revision-submitted'),
      ),
    );

describe.concurrent('handleRevisionSubmitted', () => {
  it('asks each answered reviewer to review again, once', async ({
    task,
    onTestFinished,
  }) => {
    const { event, reviewers, assignmentIds, bystander, author } =
      await seedResubmission(task, onTestFinished);

    const { result } = await run(event);

    expect(result).toEqual({
      message: '2 resubmission notification(s) recorded',
    });
    for (const [index, reviewer] of reviewers.entries()) {
      expect(await rowsFor(reviewer.authUserId)).toEqual([
        { actionRequired: true, objectId: assignmentIds[index] },
      ]);
    }
    expect(await rowsFor(bystander.authUserId)).toEqual([]);
    expect(await rowsFor(author.authUserId)).toEqual([]);
  });

  it('writes each activity and notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { event, reviewers } = await seedResubmission(task, onTestFinished);

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({
      message: '0 resubmission notification(s) recorded',
    });
    for (const reviewer of reviewers) {
      expect(await rowsFor(reviewer.authUserId)).toHaveLength(1);
    }
  });

  it('skips a reviewer who already completed the review', async ({
    task,
    onTestFinished,
  }) => {
    const { event, reviewers, firstAssignmentId } = await seedResubmission(
      task,
      onTestFinished,
    );
    await db
      .update(proposalReviewAssignments)
      .set({ status: ProposalReviewAssignmentStatus.COMPLETED })
      .where(eq(proposalReviewAssignments.id, firstAssignmentId));

    const { result } = await run(event);

    expect(result).toEqual({
      message: '1 resubmission notification(s) recorded',
    });
    expect(await rowsFor(reviewers[0]!.authUserId)).toEqual([]);
    expect(await rowsFor(reviewers[1]!.authUserId)).toHaveLength(1);
  });

  it('skips a reviewer who completes the review after the activity is recorded', async ({
    task,
    onTestFinished,
  }) => {
    const { event, reviewers, firstAssignmentId } = await seedResubmission(
      task,
      onTestFinished,
    );

    const { result } = await new InngestTestEngine({
      function: handleRevisionSubmitted,
    }).execute({
      events: [event],
      steps: [
        {
          id: `${firstAssignmentId}:record-activity`,
          handler: async () => {
            const recorded = await recordVerbActivity({
              definition: reviewRevisionSubmittedVerb,
              payload: {
                assignmentId: firstAssignmentId,
                proposalId: event.data.proposalId,
                sourceProfileId: event.data.sourceProfileId,
              },
              idempotencyKey: deriveIdempotencyKey(event.id, firstAssignmentId),
            });
            await db
              .update(proposalReviewAssignments)
              .set({ status: ProposalReviewAssignmentStatus.COMPLETED })
              .where(eq(proposalReviewAssignments.id, firstAssignmentId));
            return recorded;
          },
        },
      ],
    });

    expect(result).toEqual({
      message: '1 resubmission notification(s) recorded',
    });
    const [firstRows, secondRows] = await Promise.all(
      reviewers.map(({ authUserId }) => rowsFor(authUserId)),
    );
    expect(firstRows).toEqual([]);
    expect(secondRows).toHaveLength(1);
  });

  it('derives a stable key per event and assignment', () => {
    const eventId = '6f1c1f2e-8a1b-4c1d-9e2f-3a4b5c6d7e8f';
    const key = deriveIdempotencyKey(eventId, 'assignment-1');

    expect(key).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(deriveIdempotencyKey(eventId, 'assignment-1')).toBe(key);
    expect(deriveIdempotencyKey(eventId, 'assignment-2')).not.toBe(key);
  });
});
