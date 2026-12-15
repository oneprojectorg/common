import { InngestTestEngine } from '@inngest/test';
import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { seedDecisionJoin } from '../../../testing/decisionJoined';
import { handleDecisionJoined } from './handleDecisionJoined';

type JoinedEvent = Awaited<ReturnType<typeof seedDecisionJoin>>['event'];

const run = (event: JoinedEvent) =>
  new InngestTestEngine({ function: handleDecisionJoined }).execute({
    events: [event],
  });

const rowsFor = (authUserId: string) =>
  db
    .select({
      actorId: activities.actorId,
      category: notifications.category,
      actionRequired: notifications.actionRequired,
      snapshot: activities.snapshot,
    })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(eq(notifications.authUserId, authUserId));

describe.concurrent('handleDecisionJoined', () => {
  it('tells the inviter who joined the decision', async ({
    task,
    onTestFinished,
  }) => {
    const { event, admin, invitee } = await seedDecisionJoin(
      task,
      onTestFinished,
    );

    const { result } = await run(event);

    expect(result).toEqual({ message: '1 join notification(s) recorded' });
    expect(await rowsFor(admin.id)).toEqual([
      {
        actorId: invitee.userProfileId,
        category: 'relationshipRequests',
        actionRequired: false,
        snapshot: {
          joinerName: expect.any(String),
          processName: expect.any(String),
          decisionSlug: expect.any(String),
        },
      },
    ]);
    expect(await rowsFor(invitee.authUserId)).toEqual([]);
  });

  it('writes the notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { event, admin } = await seedDecisionJoin(task, onTestFinished);

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({ message: '0 join notification(s) recorded' });
    expect(await rowsFor(admin.id)).toHaveLength(1);
  });
});
