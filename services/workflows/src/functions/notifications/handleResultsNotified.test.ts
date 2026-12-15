import { InngestTestEngine } from '@inngest/test';
import {
  getNotificationChannels,
  listNotifications,
  revertPhase,
} from '@op/common';
import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { Events } from '@op/events';
import { realtime } from '@op/realtime/server';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { seedResultsNotified } from '../../../testing/resultsNotified';
import { handlePhaseTransitioned } from './handlePhaseTransitioned';
import { handleResultsNotified } from './handleResultsNotified';

type Seed = Awaited<ReturnType<typeof seedResultsNotified>>;

const run = (event: Seed['event']) =>
  new InngestTestEngine({ function: handleResultsNotified }).execute({
    events: [event],
  });

// Each test seeds its own users, so a user's rows all come from that test.
const rowsFor = (authUserId: string) =>
  db
    .select({
      verb: activities.verb,
      category: notifications.category,
      snapshot: activities.snapshot,
    })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(eq(notifications.authUserId, authUserId));

const verbsFor = async (authUserId: string) =>
  (await rowsFor(authUserId)).map(({ verb }) => verb).sort();

describe.concurrent('handleResultsNotified', () => {
  it('tells participants the results are in and each author their outcome', async ({
    task,
    onTestFinished,
  }) => {
    const { event, admin, member, selectedAuthor, otherAuthor } =
      await seedResultsNotified(task, onTestFinished);

    const { result } = await run(event);

    expect(result).toEqual({
      message: expect.stringMatching(
        /^[1-9]\d* results and 2 proposal result notification\(s\) recorded$/,
      ),
    });
    expect(await rowsFor(member.authUserId)).toEqual([
      {
        verb: Events.decisionResultsNotified.name,
        category: 'processUpdates',
        snapshot: expect.objectContaining({ phaseName: expect.any(String) }),
      },
    ]);
    expect(await rowsFor(selectedAuthor.authUserId)).toContainEqual({
      verb: 'proposal/result-announced',
      category: 'processUpdates',
      snapshot: expect.objectContaining({
        outcome: 'selected',
        amount: 2500,
        currency: expect.any(String),
      }),
    });
    expect(await rowsFor(otherAuthor.authUserId)).toContainEqual({
      verb: 'proposal/result-announced',
      category: 'processUpdates',
      snapshot: expect.objectContaining({
        outcome: 'notSelected',
        amount: null,
      }),
    });
    expect(await rowsFor(admin.id)).toEqual([]);
  });

  it('writes each notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { event, selectedAuthor } = await seedResultsNotified(
      task,
      onTestFinished,
    );

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({
      message: '0 results and 0 proposal result notification(s) recorded',
    });
    expect(await verbsFor(selectedAuthor.authUserId)).toEqual([
      Events.decisionResultsNotified.name,
      'proposal/result-announced',
    ]);
  });

  it('keeps the result apart from the advance into the same phase', async ({
    task,
    onTestFinished,
  }) => {
    const { event, selectedAuthor } = await seedResultsNotified(
      task,
      onTestFinished,
    );

    await new InngestTestEngine({ function: handlePhaseTransitioned }).execute({
      events: [
        {
          id: `${event.id}-confirmed`,
          name: Events.manualSelectionsConfirmed.name,
          data: {
            processInstanceId: event.data.processInstanceId,
            fromPhaseId: 'initial',
            toPhaseId: 'final',
            transitionHistoryId: event.data.transitionHistoryId,
          },
        },
      ],
    });
    await run(event);

    expect(await verbsFor(selectedAuthor.authUserId)).toEqual([
      'decision/phase-transitioned',
      Events.decisionResultsNotified.name,
      'proposal/advanced',
      'proposal/result-announced',
    ]);
  });

  it('records nothing for results that were reverted', async ({
    task,
    onTestFinished,
  }) => {
    const { event, instanceId, member } = await seedResultsNotified(
      task,
      onTestFinished,
    );
    await revertPhase({ instanceId, fromPhaseId: 'final' });

    const { result } = await run(event);

    expect(result).toEqual({
      message: '0 results and 0 proposal result notification(s) recorded',
    });
    expect(await rowsFor(member.authUserId)).toEqual([]);
  });

  it('hides recorded results once they are reverted', async ({
    task,
    onTestFinished,
  }) => {
    const { event, instanceId, selectedAuthor } = await seedResultsNotified(
      task,
      onTestFinished,
    );
    await run(event);

    await revertPhase({ instanceId, fromPhaseId: 'final' });

    const { items } = await listNotifications({
      authUserId: selectedAuthor.authUserId,
    });
    expect(items).toEqual([]);
  });
});

describe('handleResultsNotified realtime', () => {
  it("refreshes the authors' bells after their outcomes are written", async ({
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
    const { event, selectedAuthor, otherAuthor } = await seedResultsNotified(
      task,
      onTestFinished,
    );

    await run(event);

    const [channels] = publishMany.mock.lastCall ?? [];
    expect([...(channels ?? [])].sort()).toEqual(
      getNotificationChannels({
        authUserIds: [selectedAuthor.authUserId, otherAuthor.authUserId],
      }).sort(),
    );
  });
});
