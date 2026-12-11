import { InngestTestEngine } from '@inngest/test';
import { revertPhase } from '@op/common';
import { db } from '@op/db/client';
import {
  activities,
  notifications,
  stateTransitionHistory,
} from '@op/db/schema';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { seedPhaseTransition } from '../../../testing/phaseTransition';
import { handlePhaseTransitioned } from './handlePhaseTransitioned';

type Seed = Awaited<ReturnType<typeof seedPhaseTransition>>;

const run = (event: Seed['event'] | Seed['confirmedEvent']) =>
  new InngestTestEngine({ function: handlePhaseTransitioned }).execute({
    events: [event],
  });

// Each test seeds its own users, so a user's rows all come from that test.
const rowsFor = (authUserId: string) =>
  db
    .select({ verb: activities.verb, category: notifications.category })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(eq(notifications.authUserId, authUserId))
    .then((rows) =>
      rows.map(({ verb, category }) => `${verb}:${category}`).sort(),
    );

describe.concurrent('handlePhaseTransitioned', () => {
  it('tells participants about the move and the author about the proposal', async ({
    task,
    onTestFinished,
  }) => {
    const { event, member, author } = await seedPhaseTransition(
      task,
      onTestFinished,
    );

    const { result } = await run(event);

    expect(result).toEqual({
      message: expect.stringMatching(
        /^[1-9]\d* phase move and 1 proposal advance notification\(s\) recorded$/,
      ),
    });
    expect(await rowsFor(member.authUserId)).toEqual([
      'decision/phase-transitioned:processUpdates',
    ]);
    expect(await rowsFor(author.authUserId)).toEqual([
      'decision/phase-transitioned:processUpdates',
      'proposal/advanced:proposalsAndComments',
    ]);
  });

  it('writes each notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { event, author } = await seedPhaseTransition(task, onTestFinished);

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({
      message: '0 phase move and 0 proposal advance notification(s) recorded',
    });
    expect(await rowsFor(author.authUserId)).toHaveLength(2);
  });

  it('records one move when the confirmation follows the move', async ({
    task,
    onTestFinished,
  }) => {
    const { event, confirmedEvent, author } = await seedPhaseTransition(
      task,
      onTestFinished,
    );

    await run(event);
    const { result } = await run(confirmedEvent);

    expect(result).toEqual({
      message: '0 phase move and 0 proposal advance notification(s) recorded',
    });
    expect(await rowsFor(author.authUserId)).toHaveLength(2);
  });

  it('records nothing while the selection waits for an admin', async ({
    task,
    onTestFinished,
  }) => {
    const { event, member, author } = await seedPhaseTransition(
      task,
      onTestFinished,
    );
    await db
      .update(stateTransitionHistory)
      .set({ selectionConfirmedAt: null })
      .where(eq(stateTransitionHistory.id, event.data.transitionHistoryId));

    const { result } = await run(event);

    expect(result).toEqual({
      message: '0 phase move and 0 proposal advance notification(s) recorded',
    });
    expect(await rowsFor(member.authUserId)).toEqual([]);
    expect(await rowsFor(author.authUserId)).toEqual([]);
  });

  it('records nothing for a move that was reverted', async ({
    task,
    onTestFinished,
  }) => {
    const { event, instanceId, author } = await seedPhaseTransition(
      task,
      onTestFinished,
    );
    await revertPhase({ instanceId, fromPhaseId: 'final' });

    const { result } = await run(event);

    expect(result).toEqual({
      message: '0 phase move and 0 proposal advance notification(s) recorded',
    });
    expect(await rowsFor(author.authUserId)).toEqual([]);
  });
});
