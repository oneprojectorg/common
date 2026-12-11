import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { fanOutNotifications } from './fanOutNotifications';
import { recordActivity } from './recordActivity';
import { resolveNotifications } from './resolveNotifications';
import { supersedeNotifications } from './supersedeNotifications';
import { REVIEW_REMINDER } from './views';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

const seedReminder = async ({
  objectId,
  targetId,
  authUserIds,
  onTestFinished,
}: {
  objectId: string;
  targetId: string;
  authUserIds: Array<string>;
  onTestFinished: OnTestFinished;
}) => {
  const idempotencyKey = randomUUID();
  const activity = await recordActivity({
    idempotencyKey,
    verb: REVIEW_REMINDER,
    draft: {
      actorId: null,
      objectType: 'reviewer',
      objectId,
      targetType: 'processInstance',
      targetId,
      snapshot: {},
    },
  });
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, idempotencyKey));
  });
  await fanOutNotifications({
    activityId: activity!.id,
    authUserIds,
    category: 'processUpdates',
    actionRequired: true,
  });
  return activity!.id;
};

const countRows = async (activityId: string) =>
  (
    await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(eq(notifications.activityId, activityId))
  ).length;

const seedUser = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({ instanceCount: 1 });
  return setup.user.id;
};

describe.concurrent('supersedeNotifications', () => {
  it('removes the older open rows and keeps the newer one', async ({
    task,
    onTestFinished,
  }) => {
    const authUserIds = [await seedUser(task, onTestFinished)];
    const reviewerId = randomUUID();
    const instanceId = randomUUID();
    const older = await seedReminder({
      objectId: reviewerId,
      targetId: instanceId,
      authUserIds,
      onTestFinished,
    });
    const newer = await seedReminder({
      objectId: reviewerId,
      targetId: instanceId,
      authUserIds,
      onTestFinished,
    });

    const result = await supersedeNotifications({
      db,
      verb: REVIEW_REMINDER,
      objectType: 'reviewer',
      objectIds: [reviewerId],
      targetIds: [instanceId],
    });

    expect(result).toEqual({ removed: 1 });
    expect(await countRows(older)).toBe(0);
    expect(await countRows(newer)).toBe(1);
  });

  it('keeps a resolved row and a row on another target', async ({
    task,
    onTestFinished,
  }) => {
    const authUserIds = [await seedUser(task, onTestFinished)];
    const reviewerId = randomUUID();
    const instanceId = randomUUID();
    const finished = await seedReminder({
      objectId: reviewerId,
      targetId: instanceId,
      authUserIds,
      onTestFinished,
    });
    await resolveNotifications({
      db,
      verb: REVIEW_REMINDER,
      objectType: 'reviewer',
      objectIds: [reviewerId],
      targetIds: [instanceId],
    });
    const elsewhere = await seedReminder({
      objectId: reviewerId,
      targetId: randomUUID(),
      authUserIds,
      onTestFinished,
    });
    const newer = await seedReminder({
      objectId: reviewerId,
      targetId: instanceId,
      authUserIds,
      onTestFinished,
    });

    await supersedeNotifications({
      db,
      verb: REVIEW_REMINDER,
      objectType: 'reviewer',
      objectIds: [reviewerId],
      targetIds: [instanceId],
    });

    expect(await countRows(finished)).toBe(1);
    expect(await countRows(elsewhere)).toBe(1);
  });

  it('keeps the newest row when two runs supersede each other', async ({
    task,
    onTestFinished,
  }) => {
    const authUserIds = [await seedUser(task, onTestFinished)];
    const reviewerId = randomUUID();
    const instanceId = randomUUID();
    const older = await seedReminder({
      objectId: reviewerId,
      targetId: instanceId,
      authUserIds,
      onTestFinished,
    });
    const newer = await seedReminder({
      objectId: reviewerId,
      targetId: instanceId,
      authUserIds,
      onTestFinished,
    });

    const supersede = () =>
      supersedeNotifications({
        db,
        verb: REVIEW_REMINDER,
        objectType: 'reviewer',
        objectIds: [reviewerId],
        targetIds: [instanceId],
      });
    await Promise.all([supersede(), supersede()]);

    expect(await countRows(older)).toBe(0);
    expect(await countRows(newer)).toBe(1);
  });
});
