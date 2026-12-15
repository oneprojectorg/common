import { TestProfileUserDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { activities } from '@op/db/schema';
import { inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { fanOutNotifications } from './fanOutNotifications';
import { listNotifications } from './listNotifications';
import {
  getUnreadNotificationCount,
  getUnseenNotificationCount,
  markNotificationsRead,
} from './notificationReadState';
import { recordActivity } from './recordActivity';
import { PROFILE_INVITED, PROPOSAL_COMMENT_POSTED } from './views';

const seedGroups = async (
  task: { id: string },
  onFinished: (fn: () => void | Promise<void>) => void,
) => {
  const userData = new TestProfileUserDataManager(task.id, onFinished);
  const [recipient, ada, noah] = await Promise.all([
    userData.createStandaloneUser(),
    userData.createStandaloneUser(),
    userData.createStandaloneUser(),
  ]);
  const activityIds: string[] = [];
  onFinished(async () => {
    await db.delete(activities).where(inArray(activities.id, activityIds));
  });

  // The unregistered types have no visibility rule, so no post or proposal
  // has to exist behind them.
  const notify = async ({
    actor,
    verb = PROPOSAL_COMMENT_POSTED,
    targetId,
  }: {
    actor: { userProfileId: string };
    verb?: string;
    targetId: string;
  }) => {
    const activity = await recordActivity({
      idempotencyKey: randomUUID(),
      verb,
      draft: {
        actorId: actor.userProfileId,
        objectType: 'unregistered',
        objectId: randomUUID(),
        targetType: 'unregisteredTarget',
        targetId,
        snapshot: {},
      },
    });
    activityIds.push(activity!.id);
    await fanOutNotifications({
      activityId: activity!.id,
      authUserIds: [recipient.authUserId],
      category: 'processUpdates',
    });
  };

  return { recipient, ada, noah, notify };
};

describe('notification groups', () => {
  it('collapses unread rows with the same verb and target into one row with its distinct actors, newest first', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { recipient, ada, noah, notify } = await seedGroups(task, onFinished);
    const proposalA = randomUUID();
    const proposalB = randomUUID();
    await notify({ actor: noah, targetId: proposalA });
    await notify({ actor: ada, targetId: proposalB });
    await notify({ actor: ada, targetId: proposalA });
    await notify({ actor: noah, targetId: proposalA });

    const { items } = await listNotifications({
      authUserId: recipient.authUserId,
    });

    expect(items).toHaveLength(2);
    const [grouped, single] = items;
    expect(grouped?.activity.targetId).toBe(proposalA);
    expect(grouped?.group?.ids).toHaveLength(3);
    expect(grouped?.group?.ids[0]).toBe(grouped?.id);
    expect(grouped?.group?.actorCount).toBe(2);
    expect(grouped?.group?.faces.map(({ id }) => id)).toEqual([
      noah.userProfileId,
      ada.userProfileId,
    ]);
    expect(single?.activity.targetId).toBe(proposalB);
    expect(single?.group).toBeNull();
  });

  it('never groups a verb outside comments and reactions', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { recipient, ada, noah, notify } = await seedGroups(task, onFinished);
    const profile = randomUUID();
    await notify({ actor: ada, verb: PROFILE_INVITED, targetId: profile });
    await notify({ actor: noah, verb: PROFILE_INVITED, targetId: profile });

    const { items } = await listNotifications({
      authUserId: recipient.authUserId,
    });

    expect(items).toHaveLength(2);
  });

  it('keeps a group read together whole, and starts a new group for the next unread row', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { recipient, ada, noah, notify } = await seedGroups(task, onFinished);
    const proposal = randomUUID();
    await notify({ actor: noah, targetId: proposal });
    await notify({ actor: ada, targetId: proposal });
    const before = await listNotifications({
      authUserId: recipient.authUserId,
    });
    await markNotificationsRead({
      authUserId: recipient.authUserId,
      notificationIds: before.items[0]!.group!.ids,
    });
    await notify({ actor: ada, targetId: proposal });

    const { items } = await listNotifications({
      authUserId: recipient.authUserId,
    });

    expect(items.map((item) => item.readAt === null)).toEqual([true, false]);
    expect(items[0]?.group).toBeNull();
    expect(items[1]?.group?.ids).toHaveLength(2);
  });

  it('counts a group of unread rows once', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { recipient, ada, noah, notify } = await seedGroups(task, onFinished);
    const proposal = randomUUID();
    await notify({ actor: noah, targetId: proposal });
    await notify({ actor: ada, targetId: proposal });
    await notify({ actor: ada, targetId: randomUUID() });

    expect(
      await getUnreadNotificationCount({ authUserId: recipient.authUserId }),
    ).toBe(2);
    expect(
      await getUnseenNotificationCount({ authUserId: recipient.authUserId }),
    ).toBe(2);
  });

  it('pages by group', async ({ task, onTestFinished: onFinished }) => {
    const { recipient, ada, noah, notify } = await seedGroups(task, onFinished);
    const proposal = randomUUID();
    await notify({ actor: ada, targetId: randomUUID() });
    await notify({ actor: noah, targetId: proposal });
    await notify({ actor: ada, targetId: proposal });

    const first = await listNotifications({
      authUserId: recipient.authUserId,
      limit: 1,
    });
    const second = await listNotifications({
      authUserId: recipient.authUserId,
      limit: 1,
      cursor: first.next,
    });

    expect(first.items[0]?.group?.ids).toHaveLength(2);
    expect(second.items).toHaveLength(1);
    expect(second.items[0]?.group).toBeNull();
    expect(second.next).toBeNull();
  });
});
