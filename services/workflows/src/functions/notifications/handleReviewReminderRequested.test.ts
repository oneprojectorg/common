import { InngestTestEngine } from '@inngest/test';
import {
  getNotificationChannels,
  recordVerbActivity,
  reviewReminderVerb,
} from '@op/common';
import { db } from '@op/db/client';
import {
  ProposalReviewAssignmentStatus,
  activities,
  notifications,
  processInstances,
  proposalReviewAssignments,
} from '@op/db/schema';
import { realtime } from '@op/realtime/server';
import { and, asc, eq, sql } from 'drizzle-orm';
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';

import { seedReviewReminder } from '../../../testing/reviewReminder';
import { handleReviewReminderRequested } from './handleReviewReminderRequested';
import { getReviewReminderKey } from './reviewReminderKey';

type ReminderEvent = ReturnType<
  Awaited<ReturnType<typeof seedReviewReminder>>['makeEvent']
>;

const run = (event: ReminderEvent) =>
  new InngestTestEngine({ function: handleReviewReminderRequested }).execute({
    events: [event],
  });

const remindersFor = (authUserId: string) =>
  db
    .select({
      remainingCount: sql<number>`(${activities.snapshot}->>'remainingCount')::int`,
      resolvedAt: notifications.resolvedAt,
    })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        eq(activities.verb, 'review/reminder-requested'),
      ),
    )
    .orderBy(asc(activities.createdAt));

describe.concurrent('handleReviewReminderRequested', () => {
  it('reminds each named reviewer who has open reviews', async ({
    task,
    onTestFinished,
  }) => {
    const { makeEvent, reviewer, otherReviewer, finishedReviewer } =
      await seedReviewReminder(task, onTestFinished);

    const { result } = await run(
      makeEvent({
        reviewerProfileIds: [reviewer.profileId, finishedReviewer.profileId],
      }),
    );

    expect(result).toEqual({ message: '1 review reminder(s) recorded' });
    expect(await remindersFor(reviewer.authUserId)).toEqual([
      { remainingCount: 2, resolvedAt: null },
    ]);
    expect(await remindersFor(otherReviewer.authUserId)).toEqual([]);
    expect(await remindersFor(finishedReviewer.authUserId)).toEqual([]);
  });

  it('reminds every open reviewer when the phase-ending job names none', async ({
    task,
    onTestFinished,
  }) => {
    const { makeEvent, reviewer, otherReviewer, finishedReviewer } =
      await seedReviewReminder(task, onTestFinished);

    const { result } = await run(
      makeEvent({ batchId: `phase-ending:${task.id}` }),
    );

    expect(result).toEqual({ message: '2 review reminder(s) recorded' });
    expect(await remindersFor(reviewer.authUserId)).toHaveLength(1);
    expect(await remindersFor(otherReviewer.authUserId)).toEqual([
      { remainingCount: 1, resolvedAt: null },
    ]);
    expect(await remindersFor(finishedReviewer.authUserId)).toEqual([]);
  });

  it('writes each reminder once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { makeEvent, reviewer } = await seedReviewReminder(
      task,
      onTestFinished,
    );
    const event = makeEvent({ reviewerProfileIds: [reviewer.profileId] });

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({ message: '0 review reminder(s) recorded' });
    expect(await remindersFor(reviewer.authUserId)).toEqual([
      { remainingCount: 2, resolvedAt: null },
    ]);
  });

  it('replaces the older reminder when a newer one arrives', async ({
    task,
    onTestFinished,
  }) => {
    const { makeEvent, reviewer, otherReviewer } = await seedReviewReminder(
      task,
      onTestFinished,
    );

    await run(makeEvent());
    await run(makeEvent({ reviewerProfileIds: [reviewer.profileId] }));

    expect(await remindersFor(reviewer.authUserId)).toEqual([
      { remainingCount: 2, resolvedAt: null },
    ]);
    expect(await remindersFor(otherReviewer.authUserId)).toEqual([
      { remainingCount: 1, resolvedAt: null },
    ]);
  });

  it('records no reminder when the reviewer finishes after the activity is recorded', async ({
    task,
    onTestFinished,
  }) => {
    const { makeEvent, reviewer } = await seedReviewReminder(
      task,
      onTestFinished,
    );
    const event = makeEvent({ reviewerProfileIds: [reviewer.profileId] });

    const { result } = await new InngestTestEngine({
      function: handleReviewReminderRequested,
    }).execute({
      events: [event],
      steps: [
        {
          id: `${reviewer.profileId}:record-activity`,
          handler: async () => {
            const recorded = await recordVerbActivity({
              definition: reviewReminderVerb,
              payload: {
                batchId: event.data.batchId,
                processInstanceId: event.data.processInstanceId,
                phaseId: event.data.phaseId,
                reviewerProfileId: reviewer.profileId,
              },
              idempotencyKey: getReviewReminderKey(
                event.data.batchId,
                reviewer.profileId,
              ),
            });
            await db
              .update(proposalReviewAssignments)
              .set({ status: ProposalReviewAssignmentStatus.COMPLETED })
              .where(
                eq(
                  proposalReviewAssignments.reviewerProfileId,
                  reviewer.profileId,
                ),
              );
            return recorded;
          },
        },
      ],
    });

    expect(result).toEqual({ message: '0 review reminder(s) recorded' });
    expect(await remindersFor(reviewer.authUserId)).toEqual([]);
  });

  it('records no reminder when the decision leaves the phase after the activity is recorded', async ({
    task,
    onTestFinished,
  }) => {
    const { makeEvent, reviewer } = await seedReviewReminder(
      task,
      onTestFinished,
    );
    const event = makeEvent({ reviewerProfileIds: [reviewer.profileId] });

    const { result } = await new InngestTestEngine({
      function: handleReviewReminderRequested,
    }).execute({
      events: [event],
      steps: [
        {
          id: `${reviewer.profileId}:record-activity`,
          handler: async () => {
            const recorded = await recordVerbActivity({
              definition: reviewReminderVerb,
              payload: {
                batchId: event.data.batchId,
                processInstanceId: event.data.processInstanceId,
                phaseId: event.data.phaseId,
                reviewerProfileId: reviewer.profileId,
              },
              idempotencyKey: getReviewReminderKey(
                event.data.batchId,
                reviewer.profileId,
              ),
            });
            await db
              .update(processInstances)
              .set({ currentStateId: `after-${event.data.phaseId}` })
              .where(eq(processInstances.id, event.data.processInstanceId));
            return recorded;
          },
        },
      ],
    });

    expect(result).toEqual({ message: '0 review reminder(s) recorded' });
    expect(await remindersFor(reviewer.authUserId)).toEqual([]);
  });

  it('records no reminder when a phase move is in flight during the insert', async ({
    task,
    onTestFinished,
  }) => {
    const { makeEvent, reviewer } = await seedReviewReminder(
      task,
      onTestFinished,
    );
    const event = makeEvent({ reviewerProfileIds: [reviewer.profileId] });
    let phaseMove: Promise<void> | undefined;

    const { result } = await new InngestTestEngine({
      function: handleReviewReminderRequested,
    }).execute({
      events: [event],
      steps: [
        {
          id: `${reviewer.profileId}:record-activity`,
          handler: async () => {
            const recorded = await recordVerbActivity({
              definition: reviewReminderVerb,
              payload: {
                batchId: event.data.batchId,
                processInstanceId: event.data.processInstanceId,
                phaseId: event.data.phaseId,
                reviewerProfileId: reviewer.profileId,
              },
              idempotencyKey: getReviewReminderKey(
                event.data.batchId,
                reviewer.profileId,
              ),
            });
            // The move holds the instance row, as advancePhase does, and
            // commits while the reminder's insert is under way.
            let moving = false;
            phaseMove = db.transaction(async (tx) => {
              await tx
                .update(processInstances)
                .set({ currentStateId: `after-${event.data.phaseId}` })
                .where(eq(processInstances.id, event.data.processInstanceId));
              moving = true;
              await sleep(300);
            });
            while (!moving) {
              await sleep(10);
            }
            return recorded;
          },
        },
      ],
    });
    await phaseMove;

    expect(result).toEqual({ message: '0 review reminder(s) recorded' });
    expect(await remindersFor(reviewer.authUserId)).toEqual([]);
  });
});

describe('handleReviewReminderRequested realtime', () => {
  it("refreshes the reviewer's bell again once the older reminder is gone", async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('REALTIME_CHANNEL_SECRET', 'test-channel-secret');
    const publishMany = vi
      .spyOn(realtime, 'publishMany')
      .mockResolvedValue(undefined);
    onTestFinished(() => {
      publishMany.mockRestore();
      vi.unstubAllEnvs();
    });
    const { makeEvent, reviewer } = await seedReviewReminder(
      task,
      onTestFinished,
    );
    await run(makeEvent({ reviewerProfileIds: [reviewer.profileId] }));
    publishMany.mockClear();

    await run(makeEvent({ reviewerProfileIds: [reviewer.profileId] }));

    const bell = getNotificationChannels({
      authUserIds: [reviewer.authUserId],
    });
    expect(publishMany.mock.calls).toEqual([
      [bell, { mutationId: expect.any(String) }],
      [bell, { mutationId: expect.any(String) }],
    ]);
  });
});
