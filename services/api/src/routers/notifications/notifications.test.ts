import {
  PROCESS_ANNOUNCEMENT_VERB,
  createAutomatedFlag,
  createPost,
  createPostInOrganization,
  detachProposalForModeration,
  fanOutNotifications,
  getNotificationChannels,
  getNotificationChannelsForSource,
  postCommentPostedVerb,
  recordProposalCommentActivity,
  recordVerbActivity,
} from '@op/common';
import {
  TestDecisionsDataManager,
  TestOrganizationDataManager,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  activities,
  eventOutbox,
  moderationFlags,
  notifications,
  posts,
} from '@op/db/schema';
import { Events } from '@op/events';
import { realtime } from '@op/realtime/server';
import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { appRouter } from '..';
import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import {
  createChannelRecordingCaller,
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
    expect(page1.items[0]!.snapshot).toMatchObject({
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

describe('notifications.list rows by verb', () => {
  it('returns the verb, the typed snapshot and a link built on the server', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, proposal } = await seedNotifications(task, onTestFinished, [
      STAMPS[0],
    ]);
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const { items } = await caller.notifications.list({});

    expect(items).toHaveLength(1);
    const [item] = items;
    expect(item!.verb).toBe(Events.proposalCommentPosted.name);
    expect(item!.snapshot).toMatchObject({
      proposalTitle: 'Notified proposal',
      decisionSlug: setup.instance.slug,
      proposalProfileId: proposal.profileId,
    });
    expect(item!.href).toBe(
      `/decisions/${setup.instance.slug}/proposal/${proposal.profileId}`,
    );
  });

  it('gives no link when the snapshot has no decision slug', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, notificationIds } = await seedNotifications(
      task,
      onTestFinished,
      [STAMPS[0]],
    );
    await setActivitySnapshot(notificationIds[0]!, (snapshot) => ({
      ...snapshot,
      decisionSlug: null,
    }));
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const { items } = await caller.notifications.list({});

    expect(items.map(({ id }) => id)).toEqual(notificationIds);
    expect(items[0]!.href).toBeNull();
  });

  it('leaves out a row whose snapshot no longer parses, and still returns the rest', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, notificationIds } = await seedNotifications(
      task,
      onTestFinished,
    );
    await setActivitySnapshot(notificationIds[1]!, () => ({ broken: true }));
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const page = await caller.notifications.list({ limit: 3 });

    expect(page.items.map(({ id }) => id)).toEqual([
      notificationIds[2],
      notificationIds[0],
    ]);
    expect(page.next).toBeNull();
  });

  it('leaves out a row with a verb the API does not know', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, notificationIds } = await seedNotifications(
      task,
      onTestFinished,
      [STAMPS[0], STAMPS[1]],
    );
    const [notification] = await db
      .select({ activityId: notifications.activityId })
      .from(notifications)
      .where(eq(notifications.id, notificationIds[1]!));
    await db
      .update(activities)
      .set({ verb: 'unknown/verb' })
      .where(eq(activities.id, notification!.activityId));
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const { items } = await caller.notifications.list({});

    expect(items.map(({ id }) => id)).toEqual([notificationIds[0]]);
  });

  it('keeps paging past a dropped row', async ({ task, onTestFinished }) => {
    const { setup, notificationIds } = await seedNotifications(
      task,
      onTestFinished,
    );
    await setActivitySnapshot(notificationIds[1]!, () => ({ broken: true }));
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const page1 = await caller.notifications.list({ limit: 2 });
    const page2 = await caller.notifications.list({
      limit: 2,
      cursor: page1.next,
    });

    expect(page1.items.map(({ id }) => id)).toEqual([notificationIds[2]]);
    expect(page1.next).not.toBeNull();
    expect(page2.items.map(({ id }) => id)).toEqual([notificationIds[0]]);
  });
});

async function setActivitySnapshot(
  notificationId: string,
  change: (snapshot: Record<string, unknown>) => Record<string, unknown>,
) {
  const [row] = await db
    .select({ activity: activities })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(eq(notifications.id, notificationId));
  const current = row!.activity.snapshot;
  const snapshot =
    current && typeof current === 'object' && !Array.isArray(current)
      ? { ...current }
      : {};
  await db
    .update(activities)
    .set({ snapshot: change(snapshot) })
    .where(eq(activities.id, row!.activity.id));
}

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

describe('getNotificationChannelsForSource', () => {
  it('finds the bells that show a notification about the post or the proposal', async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('REALTIME_CHANNEL_SECRET', 'test-channel-secret');
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const { setup, proposal, postIds } = await seedNotifications(
      task,
      onTestFinished,
    );
    const bell = getNotificationChannels({ authUserIds: [setup.user.id] });

    await expect(
      getNotificationChannelsForSource({ type: 'post', ids: [postIds[0]!] }),
    ).resolves.toEqual(bell);
    await expect(
      getNotificationChannelsForSource({
        type: 'proposal',
        ids: [proposal.id],
      }),
    ).resolves.toEqual(bell);
    await expect(
      getNotificationChannelsForSource({
        type: 'post',
        ids: [crypto.randomUUID()],
      }),
    ).resolves.toEqual([]);
  });
});

describe('bell refresh on deletion', () => {
  it('keeps the parent author’s bell out of the reply author’s delete response', async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('REALTIME_CHANNEL_SECRET', 'test-channel-secret');
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const { setup, member, replyId } = await seedReplyNotification(
      task,
      onTestFinished,
    );
    const [parentAuthorBell] = getNotificationChannels({
      authUserIds: [setup.user.id],
    });
    const { caller, mutationChannels } = await createChannelRecordingCaller(
      member.email,
    );
    const publishMany = vi.spyOn(realtime, 'publishMany');
    onTestFinished(() => {
      publishMany.mockRestore();
    });

    await caller.organization.deletePost({ id: replyId });

    expect(mutationChannels).not.toContain(parentAuthorBell);
    expect(publishMany).toHaveBeenCalledWith(
      expect.arrayContaining([parentAuthorBell]),
      { mutationId: 'test-request-id' },
    );
  });

  it('keeps other recipients’ bells out of the proposal author’s delete response', async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('REALTIME_CHANNEL_SECRET', 'test-channel-secret');
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const { setup, proposal, notificationIds } = await seedNotifications(
      task,
      onTestFinished,
      [STAMPS[0]],
    );
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const otherRecipient = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const [seeded] = await db
      .select({ activityId: notifications.activityId })
      .from(notifications)
      .where(eq(notifications.id, notificationIds[0]!));
    await fanOutNotifications({
      activityId: seeded!.activityId,
      authUserIds: [otherRecipient.authUserId],
      category: 'proposalsAndComments',
    });
    const [otherRecipientBell] = getNotificationChannels({
      authUserIds: [otherRecipient.authUserId],
    });
    const { caller, mutationChannels } = await createChannelRecordingCaller(
      setup.userEmail,
    );
    const publishMany = vi.spyOn(realtime, 'publishMany');
    onTestFinished(() => {
      publishMany.mockRestore();
    });

    await caller.decision.deleteProposal({ proposalId: proposal.id });

    expect(mutationChannels).not.toContain(otherRecipientBell);
    expect(publishMany).toHaveBeenCalledWith(
      expect.arrayContaining([otherRecipientBell]),
      { mutationId: 'test-request-id' },
    );
  });
});

async function seedReplyNotification(
  task: { id: string },
  onFinished: (fn: () => void | Promise<void>) => void,
  {
    parentKind = 'decisionUpdate',
  }: {
    parentKind?: 'decisionUpdate' | 'proposalComment';
  } = {},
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
  const proposal =
    parentKind === 'proposalComment'
      ? await testData.createProposal({
          userEmail: setup.userEmail,
          processInstanceId: setup.instance.instance.id,
          proposalData: { title: 'Shade trees' },
        })
      : null;
  const parent = await createPost({
    content: 'We are planting trees on Saturday',
    attachmentIds: [],
    profileId: proposal ? proposal.profileId : setup.instance.profileId,
    proposalId: proposal?.id,
    authUserId: setup.user.id,
  });
  const reply = await createPost({
    content: 'Count me in',
    attachmentIds: [],
    parentPostId: parent.id,
    authUserId: member.authUserId,
  });
  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(sql`${eventOutbox.payload}->>'postId' = ${reply.id}`);
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the reply');
  }
  onFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, outboxRow.id));
    await db.delete(eventOutbox).where(eq(eventOutbox.id, outboxRow.id));
  });

  const recorded = await recordVerbActivity({
    definition: postCommentPostedVerb,
    payload: Events.commentPosted.schema.parse(outboxRow.payload),
    idempotencyKey: outboxRow.id,
  });
  await fanOutNotifications({
    activityId: recorded!.activity.id,
    authUserIds: [setup.user.id],
    category: 'proposalsAndComments',
  });

  return {
    setup,
    proposal,
    member,
    replyId: reply.id,
    parentPostId: parent.id,
  };
}

describe('notifications for replies', () => {
  it('returns a reply to a decision update that links to the updates panel', async ({
    task,
    onTestFinished,
  }) => {
    const { setup } = await seedReplyNotification(task, onTestFinished);
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const { items } = await caller.notifications.list({});

    expect(items).toHaveLength(1);
    expect(items[0]!.verb).toBe(Events.commentPosted.name);
    expect(items[0]!.snapshot).toMatchObject({
      commentExcerpt: 'Count me in',
      parentExcerpt: 'We are planting trees on Saturday',
    });
    expect(items[0]!.href).toBe(
      `/decisions/${setup.instance.slug}?panel=updates`,
    );
  });

  it('returns a reply to a proposal comment that links to the proposal', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, proposal } = await seedReplyNotification(
      task,
      onTestFinished,
      { parentKind: 'proposalComment' },
    );
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const { items } = await caller.notifications.list({});

    expect(items).toHaveLength(1);
    expect(items[0]!.verb).toBe(Events.commentPosted.name);
    expect(items[0]!.href).toBe(
      `/decisions/${setup.instance.slug}/proposal/${proposal!.profileId}`,
    );
  });

  it('leaves out a reply whose parent post moderation hides', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, parentPostId } = await seedReplyNotification(
      task,
      onTestFinished,
    );
    const { flag } = await createAutomatedFlag({
      itemType: 'post',
      itemId: parentPostId,
    });
    onTestFinished(async () => {
      await db.delete(moderationFlags).where(eq(moderationFlags.id, flag.id));
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const page = await caller.notifications.list({});

    expect(page.items).toEqual([]);
    await expect(caller.notifications.unreadCount()).resolves.toEqual({
      count: 0,
    });
  });
});

async function seedOrgThreadReply(
  task: { id: string },
  onFinished: (fn: () => void | Promise<void>) => void,
  rootKind: 'legacy' | 'profile',
) {
  const testData = new TestOrganizationDataManager(task.id, onFinished);
  const { organization, organizationProfile, adminUser, memberUsers } =
    await testData.createOrganization({ users: { admin: 1, member: 1 } });
  const [member] = memberUsers;
  const admin = await supabaseTestAdminClient?.auth.admin.getUserById(
    adminUser.authUserId,
  );
  if (!member || !admin?.data.user) {
    throw new Error('Seed failed: no org member or admin');
  }
  const rootPostId =
    rootKind === 'legacy'
      ? (
          await createPostInOrganization({
            id: organization.id,
            content: 'Volunteers needed for the garden',
            user: admin.data.user,
          })
        ).result.id
      : (
          await createPost({
            content: 'Volunteers needed for the garden',
            attachmentIds: [],
            profileId: organizationProfile.id,
            authUserId: adminUser.authUserId,
          })
        ).id;
  const comment = await createPost({
    content: 'I can help',
    attachmentIds: [],
    parentPostId: rootPostId,
    authUserId: member.authUserId,
  });
  const reply = await createPost({
    content: 'Thank you',
    attachmentIds: [],
    parentPostId: comment.id,
    authUserId: adminUser.authUserId,
  });
  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(sql`${eventOutbox.payload}->>'postId' = ${reply.id}`);
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the reply');
  }
  onFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, outboxRow.id));
    await db
      .delete(posts)
      .where(inArray(posts.id, [reply.id, comment.id, rootPostId]));
  });
  const recorded = await recordVerbActivity({
    definition: postCommentPostedVerb,
    payload: Events.commentPosted.schema.parse(outboxRow.payload),
    idempotencyKey: outboxRow.id,
  });
  if (!recorded) {
    throw new Error('Seed failed: the reply recorded no activity');
  }
  await fanOutNotifications({
    activityId: recorded.activity.id,
    authUserIds: [member.authUserId],
    category: 'proposalsAndComments',
  });

  return {
    memberEmail: member.email,
    threadPath: `/profile/${organizationProfile.slug}/posts/${rootPostId}`,
  };
}

describe.concurrent('notifications for replies in an org thread', () => {
  it.for(['legacy', 'profile'] as const)(
    'links a reply to a comment to the thread on the org profile (%s org post)',
    async (rootKind, { task, onTestFinished }) => {
      const { memberEmail, threadPath } = await seedOrgThreadReply(
        task,
        onTestFinished,
        rootKind,
      );
      const caller = await createAuthenticatedCaller(memberEmail);

      const { items } = await caller.notifications.list({});

      expect(items.map(({ href }) => href)).toEqual([threadPath]);
    },
  );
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
