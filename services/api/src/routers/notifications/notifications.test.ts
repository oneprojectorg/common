import {
  PROCESS_ANNOUNCEMENT_VERB,
  createAutomatedFlag,
  createPost,
  detachProposalForModeration,
  fanOutNotifications,
  recordProposalCommentActivity,
} from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  activities,
  eventOutbox,
  moderationFlags,
  notifications,
} from '@op/db/schema';
import { Events } from '@op/events';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';

import { appRouter } from '..';
import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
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

const STAMPS = [
  '2026-01-01T10:00:00.000Z',
  '2026-01-01T11:00:00.000Z',
  '2026-01-01T12:00:00.000Z',
] as const;

async function seedNotifications(
  task: { id: string },
  onFinished: (fn: () => void | Promise<void>) => void,
  stamps: ReadonlyArray<string> = STAMPS,
) {
  const testData = new TestDecisionsDataManager(task.id, onFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const proposal = await testData.createProposal({
    userEmail: setup.userEmail,
    processInstanceId: setup.instance.instance.id,
    proposalData: { title: 'Notified proposal' },
  });

  const notificationIds: string[] = [];
  const postIds: string[] = [];

  for (const [index, stamp] of stamps.entries()) {
    const post = await createPost({
      content: `Comment number ${index + 1}`,
      attachmentIds: [],
      profileId: proposal.profileId,
      proposalId: proposal.id,
      authUserId: setup.user.id,
    });
    const [outboxRow] = await db
      .select()
      .from(eventOutbox)
      .where(sql`${eventOutbox.payload}->>'postId' = ${post.id}`);
    if (!outboxRow) {
      throw new Error('Seed failed: no outbox row');
    }
    onFinished(async () => {
      await db
        .delete(activities)
        .where(eq(activities.idempotencyKey, outboxRow.id));
      await db.delete(eventOutbox).where(eq(eventOutbox.id, outboxRow.id));
    });

    const payload = Events.proposalCommentPosted.schema.parse(
      outboxRow.payload,
    );
    const recorded = await recordProposalCommentActivity({
      idempotencyKey: outboxRow.id,
      ...payload,
    });
    await fanOutNotifications({
      activityId: recorded!.activity.id,
      authUserIds: [setup.user.id],
      category: 'proposalsAndComments',
    });
    const [row] = await db
      .update(notifications)
      .set({ createdAt: stamp })
      .where(eq(notifications.activityId, recorded!.activity.id))
      .returning({ id: notifications.id });
    notificationIds.push(row!.id);
    postIds.push(post.id);
  }

  return { setup, proposal, notificationIds, postIds };
}

describe('notifications.list', () => {
  it('pages the caller’s notifications newest first', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, notificationIds } = await seedNotifications(
      task,
      onTestFinished,
    );
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const page1 = await caller.notifications.list({ limit: 2 });
    expect(page1.items).toHaveLength(2);
    expect(page1.next).not.toBeNull();
    expect(page1.items.map(({ id }) => id)).toEqual([
      notificationIds[2],
      notificationIds[1],
    ]);
    expect(page1.items[0]!.category).toBe('proposalsAndComments');
    expect(page1.items[0]!.activity.snapshot).toMatchObject({
      proposalTitle: 'Notified proposal',
      commentExcerpt: 'Comment number 3',
    });

    const page2 = await caller.notifications.list({
      limit: 2,
      cursor: page1.next,
    });
    expect(page2.items.map(({ id }) => id)).toEqual([notificationIds[0]]);
    expect(page2.next).toBeNull();
  });

  it('keeps microsecond precision in the cursor', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, notificationIds } = await seedNotifications(
      task,
      onTestFinished,
      [
        '2026-01-01T10:00:00.123100Z',
        '2026-01-01T10:00:00.123456Z',
        '2026-01-01T12:00:00.000000Z',
      ],
    );
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const page1 = await caller.notifications.list({ limit: 2 });
    const page2 = await caller.notifications.list({
      limit: 2,
      cursor: page1.next,
    });

    expect(page1.items.map(({ id }) => id)).toEqual([
      notificationIds[2],
      notificationIds[1],
    ]);
    expect(page2.items.map(({ id }) => id)).toEqual([notificationIds[0]]);
  });
});

describe('notifications for hidden comments', () => {
  it('leaves out a notification whose comment moderation hides', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, notificationIds, postIds } = await seedNotifications(
      task,
      onTestFinished,
    );
    const { flag } = await createAutomatedFlag({
      itemType: 'post',
      itemId: postIds[2]!,
    });
    onTestFinished(async () => {
      await db.delete(moderationFlags).where(eq(moderationFlags.id, flag.id));
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const page = await caller.notifications.list({});

    expect(page.items.map(({ id }) => id)).toEqual([
      notificationIds[1],
      notificationIds[0],
    ]);
    await expect(caller.notifications.unreadCount()).resolves.toEqual({
      count: 2,
    });
  });
});

describe('notifications for removed sources', () => {
  it('leaves out a notification whose comment was deleted', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, notificationIds, postIds } = await seedNotifications(
      task,
      onTestFinished,
    );
    const caller = await createAuthenticatedCaller(setup.userEmail);
    await caller.organization.deletePost({ id: postIds[2]! });

    const page = await caller.notifications.list({});

    expect(page.items.map(({ id }) => id)).toEqual([
      notificationIds[1],
      notificationIds[0],
    ]);
    await expect(caller.notifications.unreadCount()).resolves.toEqual({
      count: 2,
    });
  });

  it('leaves out notifications for a deleted proposal', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, proposal } = await seedNotifications(task, onTestFinished);
    const caller = await createAuthenticatedCaller(setup.userEmail);
    await caller.decision.deleteProposal({ proposalId: proposal.id });

    const page = await caller.notifications.list({});

    expect(page.items).toEqual([]);
    await expect(caller.notifications.unreadCount()).resolves.toEqual({
      count: 0,
    });
  });

  it('leaves out notifications for a proposal taken down by moderation', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, proposal } = await seedNotifications(task, onTestFinished);
    await detachProposalForModeration({ proposalId: proposal.id });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const page = await caller.notifications.list({});

    expect(page.items).toEqual([]);
    await expect(caller.notifications.unreadCount()).resolves.toEqual({
      count: 0,
    });
  });
});

describe('notifications read state', () => {
  it('counts unread, marks read, and scopes writes to the caller', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, notificationIds } = await seedNotifications(
      task,
      onTestFinished,
    );
    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(caller.notifications.unreadCount()).resolves.toEqual({
      count: 3,
    });

    const otherData = new TestDecisionsDataManager(
      `${task.id}-other`,
      onTestFinished,
    );
    const otherSetup = await otherData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const otherCaller = await createAuthenticatedCaller(otherSetup.userEmail);
    await expect(
      otherCaller.notifications.markRead({ ids: [notificationIds[0]!] }),
    ).resolves.toEqual({ updated: 0 });

    await expect(
      caller.notifications.markRead({ ids: [notificationIds[0]!] }),
    ).resolves.toEqual({ updated: 1 });
    await expect(caller.notifications.unreadCount()).resolves.toEqual({
      count: 2,
    });

    await expect(caller.notifications.markAllRead()).resolves.toEqual({
      updated: 2,
    });
    await expect(caller.notifications.unreadCount()).resolves.toEqual({
      count: 0,
    });

    const page = await caller.notifications.list({});
    expect(page.items.every(({ readAt }) => readAt !== null)).toBe(true);
  });
});

describe('notifications.processAnnouncementSeen', () => {
  // The shared activity outlives each test's users.
  afterAll(async () => {
    await db
      .delete(activities)
      .where(eq(activities.verb, PROCESS_ANNOUNCEMENT_VERB));
  });

  it('reports the announcement unseen until the account marks it, and seen after', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ grantAccess: true });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.notifications.processAnnouncementSeen(),
    ).resolves.toEqual({ seen: false });

    await caller.notifications.markProcessAnnouncementSeen();

    await expect(
      caller.notifications.processAnnouncementSeen(),
    ).resolves.toEqual({ seen: true });
  });

  it('keeps one row for an account that marks the announcement twice', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ grantAccess: true });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    await caller.notifications.markProcessAnnouncementSeen();
    await caller.notifications.markProcessAnnouncementSeen();

    const rows = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(eq(notifications.authUserId, setup.user.id));
    expect(rows).toHaveLength(1);
  });

  it('leaves another account unseen', async ({ task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const first = await testData.createDecisionSetup({ grantAccess: true });
    const second = await testData.createDecisionSetup({ grantAccess: true });
    const firstCaller = await createAuthenticatedCaller(first.userEmail);
    const secondCaller = await createAuthenticatedCaller(second.userEmail);

    await firstCaller.notifications.markProcessAnnouncementSeen();

    await expect(
      secondCaller.notifications.processAnnouncementSeen(),
    ).resolves.toEqual({ seen: false });

    // Joins the activity the first account created.
    await secondCaller.notifications.markProcessAnnouncementSeen();

    await expect(
      secondCaller.notifications.processAnnouncementSeen(),
    ).resolves.toEqual({ seen: true });
  });

  it('stays out of the feed and the unread count', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, notificationIds } = await seedNotifications(
      task,
      onTestFinished,
    );
    const caller = await createAuthenticatedCaller(setup.userEmail);

    await caller.notifications.markProcessAnnouncementSeen();

    const page = await caller.notifications.list({});
    expect(page.items.map(({ id }) => id)).toEqual(
      [...notificationIds].reverse(),
    );
    await expect(caller.notifications.unreadCount()).resolves.toEqual({
      count: 3,
    });
  });
});

describeAccessTierGating('notifications', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(caller.notifications.list({}), 'none');
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(caller.notifications.list({}), 'anon');
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects out-of-network user-JWT caller at the tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(caller.notifications.list({}), 'user');
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.notifications.list({}));
    },
  ),
});
