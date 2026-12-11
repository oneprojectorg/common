import { InngestTestEngine } from '@inngest/test';
import { recordVerbActivity, reviewRevisionRequestedVerb } from '@op/common';
import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { and, eq } from 'drizzle-orm';
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';

import { notificationsFor } from '../../../testing/proposalComment';
import { seedRevisionRequest } from '../../../testing/revisionRequest';
import { handleRevisionRequested } from './handleRevisionRequested';

const run = (event: Awaited<ReturnType<typeof seedRevisionRequest>>['event']) =>
  new InngestTestEngine({ function: handleRevisionRequested }).execute({
    events: [event],
  });

const actionRequiredFor = (authUserId: string, idempotencyKey: string) =>
  db
    .select({ actionRequired: notifications.actionRequired })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        eq(activities.idempotencyKey, idempotencyKey),
      ),
    )
    .then((rows) => rows.map(({ actionRequired }) => actionRequired));

describe.concurrent('handleRevisionRequested', () => {
  it('asks the submitter to act on the request', async ({
    task,
    onTestFinished,
  }) => {
    const { event, author } = await seedRevisionRequest(task, onTestFinished);

    const { result } = await run(event);

    expect(result).toEqual({
      message: '1 revision request notification(s) recorded',
    });
    expect(await notificationsFor(author.authUserId, event.id)).toHaveLength(1);
    expect(await actionRequiredFor(author.authUserId, event.id)).toEqual([
      true,
    ]);
  });

  it('writes the activity and the notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { event, author } = await seedRevisionRequest(task, onTestFinished);

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({
      message: '0 revision request notification(s) recorded',
    });
    expect(await notificationsFor(author.authUserId, event.id)).toHaveLength(1);
  });

  it('does not notify the reviewer', async ({ task, onTestFinished }) => {
    const { event, reviewer } = await seedRevisionRequest(task, onTestFinished);

    await run(event);

    expect(await notificationsFor(reviewer.authUserId, event.id)).toEqual([]);
  });

  it('records nothing when the request is cancelled before the event runs', async ({
    task,
    onTestFinished,
  }) => {
    const { event, author, cancel } = await seedRevisionRequest(
      task,
      onTestFinished,
    );
    await cancel();

    const { result } = await run(event);

    expect(result).toEqual({
      message: 'Revision request is no longer open; no notification',
    });
    expect(await notificationsFor(author.authUserId, event.id)).toEqual([]);
  });

  it('records no notification when the request is cancelled after the activity is recorded', async ({
    task,
    onTestFinished,
  }) => {
    const { event, author, cancel } = await seedRevisionRequest(
      task,
      onTestFinished,
    );

    const { result } = await new InngestTestEngine({
      function: handleRevisionRequested,
    }).execute({
      events: [event],
      steps: [
        {
          id: 'record-activity',
          handler: async () => {
            const recorded = await recordVerbActivity({
              definition: reviewRevisionRequestedVerb,
              payload: event.data,
              idempotencyKey: event.id,
            });
            await cancel();
            return recorded;
          },
        },
      ],
    });

    expect(result).toEqual({
      message: 'Revision request is no longer open; no notification',
    });
    expect(await notificationsFor(author.authUserId, event.id)).toEqual([]);
  });
});

describe('handleRevisionRequested while the request is answered', () => {
  it('resolves the row when the request is cancelled during the insert', async ({
    task,
    onTestFinished,
  }) => {
    const { event, author, cancel } = await seedRevisionRequest(
      task,
      onTestFinished,
    );
    const { getClosedReason } = reviewRevisionRequestedVerb;
    if (!getClosedReason) {
      throw new Error('The verb has no getClosedReason');
    }
    let cancelled: Promise<unknown> = Promise.resolve();
    const spy = vi
      .spyOn(reviewRevisionRequestedVerb, 'getClosedReason')
      .mockImplementation(async (input) => {
        const reason = await getClosedReason(input);
        if (input.payload.revisionRequestId === event.data.revisionRequestId) {
          cancelled = cancel();
          await sleep(300);
        }
        return reason;
      });
    onTestFinished(() => spy.mockRestore());

    await run(event);
    await cancelled;

    const rows = await db
      .select({ resolvedAt: notifications.resolvedAt })
      .from(notifications)
      .innerJoin(activities, eq(notifications.activityId, activities.id))
      .where(
        and(
          eq(notifications.authUserId, author.authUserId),
          eq(activities.idempotencyKey, event.id),
        ),
      );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.resolvedAt).not.toBeNull();
  });
});
