import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { fanOutNotifications } from './fanOutNotifications';
import { recordActivity } from './recordActivity';
import { resolveNotifications } from './resolveNotifications';
import { REVISION_REQUESTED } from './views';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

const seedRows = async ({
  verb = REVISION_REQUESTED,
  objectId = randomUUID(),
  targetId = null,
  actionRequired = true,
  authUserIds,
  onTestFinished,
}: {
  verb?: string;
  objectId?: string;
  targetId?: string | null;
  actionRequired?: boolean;
  authUserIds: Array<string>;
  onTestFinished: OnTestFinished;
}) => {
  const idempotencyKey = randomUUID();
  const activity = await recordActivity({
    idempotencyKey,
    verb,
    draft: {
      actorId: null,
      objectType: 'proposalReviewRequest',
      objectId,
      targetType: targetId ? 'processInstance' : null,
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
    category: 'proposalsAndComments',
    actionRequired,
  });

  return { objectId, activityId: activity!.id };
};

const rowsFor = (activityId: string) =>
  db
    .select({
      authUserId: notifications.authUserId,
      readAt: notifications.readAt,
      resolvedAt: notifications.resolvedAt,
    })
    .from(notifications)
    .where(eq(notifications.activityId, activityId));

const seedUsers = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({ instanceCount: 1 });
  const member = await testData.createMemberUser({
    organization: setup.organization,
  });
  return [setup.user.id, member.authUserId];
};

describe.concurrent('resolveNotifications', () => {
  it('resolves only the rows on the given targets', async ({
    task,
    onTestFinished,
  }) => {
    const authUserIds = await seedUsers(task, onTestFinished);
    const objectId = randomUUID();
    const [kept, resolved] = await Promise.all(
      [randomUUID(), randomUUID()].map((targetId) =>
        seedRows({ objectId, targetId, authUserIds, onTestFinished }),
      ),
    );
    const [resolvedActivity] = await db
      .select({ targetId: activities.targetId })
      .from(activities)
      .where(eq(activities.id, resolved!.activityId));

    const result = await resolveNotifications({
      db,
      verb: REVISION_REQUESTED,
      objectType: 'proposalReviewRequest',
      objectIds: [objectId],
      targetIds: [resolvedActivity!.targetId!],
    });

    expect(result).toEqual({ resolved: 2 });
    for (const row of await rowsFor(kept!.activityId)) {
      expect(row.resolvedAt).toBeNull();
    }
  });

  it('resolves and reads the open action rows of every recipient', async ({
    task,
    onTestFinished,
  }) => {
    const authUserIds = await seedUsers(task, onTestFinished);
    const { objectId, activityId } = await seedRows({
      authUserIds,
      onTestFinished,
    });

    const result = await resolveNotifications({
      db,
      verb: REVISION_REQUESTED,
      objectType: 'proposalReviewRequest',
      objectIds: [objectId],
    });

    expect(result.resolved).toBe(2);
    expect([...result.authUserIds].sort()).toEqual([...authUserIds].sort());
    const rows = await rowsFor(activityId);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.resolvedAt).not.toBeNull();
      expect(row.readAt).not.toBeNull();
    }
  });

  it('leaves rows for another object, another verb, or no action open', async ({
    task,
    onTestFinished,
  }) => {
    const authUserIds = await seedUsers(task, onTestFinished);
    const target = await seedRows({ authUserIds, onTestFinished });
    const others = await Promise.all([
      seedRows({ authUserIds, onTestFinished }),
      seedRows({
        verb: 'comment/posted',
        objectId: target.objectId,
        authUserIds,
        onTestFinished,
      }),
      seedRows({
        objectId: target.objectId,
        actionRequired: false,
        authUserIds,
        onTestFinished,
      }),
    ]);

    await resolveNotifications({
      db,
      verb: REVISION_REQUESTED,
      objectType: 'proposalReviewRequest',
      objectIds: [target.objectId],
    });

    const untouched = await db
      .select({ resolvedAt: notifications.resolvedAt })
      .from(notifications)
      .where(
        inArray(
          notifications.activityId,
          others.map(({ activityId }) => activityId),
        ),
      );
    expect(untouched).toHaveLength(6);
    expect(untouched.every(({ resolvedAt }) => resolvedAt === null)).toBe(true);
  });

  it('keeps the first resolution when it runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const authUserIds = await seedUsers(task, onTestFinished);
    const { objectId, activityId } = await seedRows({
      authUserIds,
      onTestFinished,
    });
    const input = {
      db,
      verb: REVISION_REQUESTED,
      objectType: 'proposalReviewRequest',
      objectIds: [objectId],
    };

    await resolveNotifications(input);
    const first = await rowsFor(activityId);
    const second = await resolveNotifications(input);

    expect(second).toEqual({ resolved: 0, authUserIds: [] });
    expect(await rowsFor(activityId)).toEqual(first);
  });

  it('does nothing for an empty list of objects', async () => {
    await expect(
      resolveNotifications({
        db,
        verb: REVISION_REQUESTED,
        objectType: 'proposalReviewRequest',
        objectIds: [],
      }),
    ).resolves.toEqual({ resolved: 0, authUserIds: [] });
  });

  it('leaves the rows open when the transaction rolls back', async ({
    task,
    onTestFinished,
  }) => {
    const authUserIds = await seedUsers(task, onTestFinished);
    const { objectId, activityId } = await seedRows({
      authUserIds,
      onTestFinished,
    });

    await expect(
      db.transaction(async (tx) => {
        await resolveNotifications({
          db: tx,
          verb: REVISION_REQUESTED,
          objectType: 'proposalReviewRequest',
          objectIds: [objectId],
        });
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');

    const rows = await rowsFor(activityId);
    expect(rows.every(({ resolvedAt }) => resolvedAt === null)).toBe(true);
  });
});
