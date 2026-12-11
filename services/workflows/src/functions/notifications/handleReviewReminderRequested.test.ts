import { InngestTestEngine } from '@inngest/test';
import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { and, asc, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { seedReviewReminder } from '../../../testing/reviewReminder';
import { handleReviewReminderRequested } from './handleReviewReminderRequested';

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
});
