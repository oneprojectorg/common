import {
  createPost,
  fanOutNotifications,
  getNotificationChannels,
  getNotificationChannelsForSource,
  postReactionAddedVerb,
  recordVerbActivity,
  toggleLike,
} from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { appRouter } from '..';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

async function seedLikeNotification(
  task: { id: string },
  onFinished: (fn: () => void | Promise<void>) => void,
) {
  const testData = new TestDecisionsDataManager(task.id, onFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const member = await testData.createMemberUser({
    organization: setup.organization,
    instanceProfileIds: [setup.instance.profileId],
  });
  const post = await createPost({
    content: 'We are planting trees on Saturday',
    attachmentIds: [],
    profileId: setup.instance.profileId,
    authUserId: setup.user.id,
  });
  const memberCaller = await createAuthenticatedCaller(member.email);
  await memberCaller.organization.toggleLike({ postId: post.id });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.postReactionAdded.name),
        sql`${eventOutbox.payload}->>'postId' = ${post.id}`,
      ),
    );
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the like');
  }
  onFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, outboxRow.id));
  });

  const recorded = await recordVerbActivity({
    definition: postReactionAddedVerb,
    payload: Events.postReactionAdded.schema.parse(outboxRow.payload),
    idempotencyKey: outboxRow.id,
  });
  await fanOutNotifications({
    activityId: recorded!.activity.id,
    authUserIds: [setup.user.id],
    category: 'proposalsAndComments',
  });

  return { setup, member, memberCaller, postId: post.id };
}

describe('notifications for likes', () => {
  it('returns a like on a decision update that links to the updates panel', async ({
    task,
    onTestFinished,
  }) => {
    const { setup } = await seedLikeNotification(task, onTestFinished);
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const { items } = await caller.notifications.list({});

    expect(items).toHaveLength(1);
    expect(items[0]!.verb).toBe(Events.postReactionAdded.name);
    expect(items[0]!.snapshot).toMatchObject({
      reactionType: 'like',
      postExcerpt: 'We are planting trees on Saturday',
    });
    expect(items[0]!.href).toBe(
      `/decisions/${setup.instance.slug}?panel=updates`,
    );
  });

  it('leaves out a like that was taken back', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, memberCaller, postId } = await seedLikeNotification(
      task,
      onTestFinished,
    );
    await memberCaller.organization.toggleLike({ postId });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const page = await caller.notifications.list({});

    expect(page.items).toEqual([]);
    await expect(caller.notifications.unreadCount()).resolves.toEqual({
      count: 0,
    });
  });

  it("names the author's bell when a like is taken back", async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('REALTIME_CHANNEL_SECRET', 'test-channel-secret');
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const { setup, member, postId } = await seedLikeNotification(
      task,
      onTestFinished,
    );

    const { removedReactionIds } = await toggleLike({
      user: { id: member.authUserId },
      postId,
    });

    await expect(
      getNotificationChannelsForSource({
        type: 'postReaction',
        ids: removedReactionIds,
      }),
    ).resolves.toEqual(
      getNotificationChannels({ authUserIds: [setup.user.id] }),
    );
  });

  it('shows one like when the relay runs after a like, an unlike and a like', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const post = await createPost({
      content: 'We are planting trees on Saturday',
      attachmentIds: [],
      profileId: setup.instance.profileId,
      authUserId: setup.user.id,
    });
    const memberCaller = await createAuthenticatedCaller(member.email);
    await memberCaller.organization.toggleLike({ postId: post.id });
    await memberCaller.organization.toggleLike({ postId: post.id });
    await memberCaller.organization.toggleLike({ postId: post.id });

    const outboxRows = await db
      .select()
      .from(eventOutbox)
      .where(
        and(
          eq(eventOutbox.eventName, Events.postReactionAdded.name),
          sql`${eventOutbox.payload}->>'postId' = ${post.id}`,
        ),
      );
    expect(outboxRows).toHaveLength(2);
    onTestFinished(async () => {
      await db.delete(activities).where(
        inArray(
          activities.idempotencyKey,
          outboxRows.map(({ id }) => id),
        ),
      );
    });

    for (const row of outboxRows) {
      const recorded = await recordVerbActivity({
        definition: postReactionAddedVerb,
        payload: Events.postReactionAdded.schema.parse(row.payload),
        idempotencyKey: row.id,
      });
      if (recorded) {
        await fanOutNotifications({
          activityId: recorded.activity.id,
          authUserIds: [setup.user.id],
          category: 'proposalsAndComments',
        });
      }
    }
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const { items } = await caller.notifications.list({});

    expect(items).toHaveLength(1);
  });

  it('records a like from an event sent before the event carried the reaction id', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const post = await createPost({
      content: 'We are planting trees on Saturday',
      attachmentIds: [],
      profileId: setup.instance.profileId,
      authUserId: setup.user.id,
    });
    const memberCaller = await createAuthenticatedCaller(member.email);
    await memberCaller.organization.toggleLike({ postId: post.id });
    const [outboxRow] = await db
      .select()
      .from(eventOutbox)
      .where(
        and(
          eq(eventOutbox.eventName, Events.postReactionAdded.name),
          sql`${eventOutbox.payload}->>'postId' = ${post.id}`,
        ),
      );
    if (!outboxRow) {
      throw new Error('Seed failed: no outbox row for the like');
    }
    const { reactionId, ...legacyPayload } =
      Events.postReactionAdded.schema.parse(outboxRow.payload);
    const idempotencyKey = randomUUID();
    onTestFinished(async () => {
      await db
        .delete(activities)
        .where(eq(activities.idempotencyKey, idempotencyKey));
    });

    const recorded = await recordVerbActivity({
      definition: postReactionAddedVerb,
      payload: Events.postReactionAdded.schema.parse(legacyPayload),
      idempotencyKey,
    });

    expect(recorded?.activity.objectId).toBe(reactionId);
  });
});
