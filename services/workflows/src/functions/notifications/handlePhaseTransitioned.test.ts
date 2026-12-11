import { InngestTestEngine } from '@inngest/test';
import {
  getNotificationChannels,
  revertPhase,
  submitManualSelection,
} from '@op/common';
import { supabaseTestAdminClient } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  activities,
  eventOutbox,
  notifications,
  stateTransitionHistory,
} from '@op/db/schema';
import { Events } from '@op/events';
import { realtime } from '@op/realtime/server';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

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

  it('tells everyone once an admin confirms a held selection', async ({
    task,
    onTestFinished,
  }) => {
    const { event, instanceId, member, author, adminAuthUserId, proposalId } =
      await seedPhaseTransition(task, onTestFinished);
    await db
      .update(stateTransitionHistory)
      .set({ selectionConfirmedAt: null })
      .where(eq(stateTransitionHistory.id, event.data.transitionHistoryId));
    await run(event);
    const { data } =
      await supabaseTestAdminClient.auth.admin.getUserById(adminAuthUserId);
    if (!data.user) {
      throw new Error('Seed failed: no auth user for the admin');
    }

    await submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [proposalId],
      user: data.user,
    });
    const [outboxRow] = await db
      .select()
      .from(eventOutbox)
      .where(
        and(
          eq(eventOutbox.eventName, Events.manualSelectionsConfirmed.name),
          sql`${eventOutbox.payload}->>'processInstanceId' = ${instanceId}`,
        ),
      );
    if (!outboxRow) {
      throw new Error('The confirmation wrote no outbox row');
    }
    const { result } = await new InngestTestEngine({
      function: handlePhaseTransitioned,
    }).execute({
      events: [
        {
          id: outboxRow.id,
          name: Events.manualSelectionsConfirmed.name,
          data: Events.manualSelectionsConfirmed.schema.parse(
            outboxRow.payload,
          ),
        },
      ],
    });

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

describe('handlePhaseTransitioned realtime', () => {
  it("refreshes the author's bell after the proposal advance is written", async ({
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
    const { event, author } = await seedPhaseTransition(task, onTestFinished);

    await run(event);

    expect(publishMany).toHaveBeenLastCalledWith(
      getNotificationChannels({ authUserIds: [author.authUserId] }),
      { mutationId: expect.any(String) },
    );
  });
});
