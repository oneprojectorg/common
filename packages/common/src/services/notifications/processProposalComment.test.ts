import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
  setAnonymousParticipation,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  activities,
  eventOutbox,
  notificationDeliveries,
  notifications,
} from '@op/db/schema';
import { Events } from '@op/events';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, onTestFinished } from 'vitest';

import { setProcessVisibility } from '../decision/setProcessVisibility';
import { createPost } from '../posts/createPost';
import { fanOutNotifications } from './fanOutNotifications';
import { fanOutToRecipients } from './fanOutToRecipients';
import { listNotifications } from './listNotifications';
import {
  listUndeliveredNotifications,
  recordNotificationDeliveries,
} from './notificationDeliveries';
import { recordActivity } from './recordActivity';
import { getPostCommentContext } from './recordPostCommentActivity';
import { recordProposalCommentActivity } from './recordProposalCommentActivity';
import { COMMENT_POSTED } from './views';

const seedProposalComment = async (
  task: { id: string },
  onFinished: (fn: () => void | Promise<void>) => void,
) => {
  const testData = new TestDecisionsDataManager(task.id, onFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const proposal = await testData.createProposal({
    userEmail: setup.userEmail,
    processInstanceId: setup.instance.instance.id,
    proposalData: { title: 'Fan-out target' },
  });
  const post = await createPost({
    content: 'A comment worth notifying about',
    profileId: proposal.profileId,
    proposalId: proposal.id,
    authUserId: setup.user.id,
  });
  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(sql`${eventOutbox.payload}->>'postId' = ${post.id}`);
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the comment');
  }

  onFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, outboxRow.id));
    await db.delete(eventOutbox).where(eq(eventOutbox.id, outboxRow.id));
  });

  const payload = Events.proposalCommentPosted.schema.parse(outboxRow.payload);

  return { testData, setup, proposal, post, outboxRow, payload };
};

describe('recordProposalCommentActivity', () => {
  it('records the activity with actor, object, target, and snapshot, idempotent on the key', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { proposal, post, outboxRow, payload } = await seedProposalComment(
      task,
      onFinished,
    );

    const first = await recordProposalCommentActivity({
      idempotencyKey: outboxRow.id,
      ...payload,
    });
    const second = await recordProposalCommentActivity({
      idempotencyKey: outboxRow.id,
      ...payload,
    });

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(second!.activity.id).toBe(first!.activity.id);

    const { activity, context } = first!;
    expect(activity.verb).toBe(Events.proposalCommentPosted.name);
    expect(activity.actorId).toBe(payload.authorProfileId);
    expect(activity.objectType).toBe('post');
    expect(activity.objectId).toBe(post.id);
    expect(activity.targetType).toBe('proposal');
    expect(activity.targetId).toBe(proposal.id);
    expect(activity.snapshot).toMatchObject({
      proposalTitle: 'Fan-out target',
      commentExcerpt: 'A comment worth notifying about',
    });
    expect(context.proposalTitle).toBe('Fan-out target');
    expect(context.submittedByProfileId).not.toBeNull();
  });

  it('returns null when the proposal is gone', async () => {
    const result = await recordProposalCommentActivity({
      idempotencyKey: randomUUID(),
      postId: randomUUID(),
      proposalId: randomUUID(),
      authorProfileId: randomUUID(),
    });

    expect(result).toBeNull();
  });
});

describe('fanOutNotifications', () => {
  it('inserts one row per user and nothing on replay', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { setup, outboxRow, payload } = await seedProposalComment(
      task,
      onFinished,
    );
    const recorded = await recordProposalCommentActivity({
      idempotencyKey: outboxRow.id,
      ...payload,
    });
    const activityId = recorded!.activity.id;

    const first = await fanOutNotifications({
      activityId,
      authUserIds: [setup.user.id],
      category: 'proposalsAndComments',
    });
    const second = await fanOutNotifications({
      activityId,
      authUserIds: [setup.user.id],
      category: 'proposalsAndComments',
    });

    expect(first.inserted).toBe(1);
    expect(second.inserted).toBe(0);

    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.activityId, activityId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.authUserId).toBe(setup.user.id);
    expect(rows[0]!.category).toBe('proposalsAndComments');
    expect(rows[0]!.actionRequired).toBe(false);
    expect(rows[0]!.readAt).toBeNull();
  });
});

describe('fanOutNotifications in chunks', () => {
  it('inserts every recipient when the list spans several chunks', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { outboxRow, payload } = await seedProposalComment(task, onFinished);
    const recorded = await recordProposalCommentActivity({
      idempotencyKey: outboxRow.id,
      ...payload,
    });
    const activityId = recorded!.activity.id;
    const userData = new TestProfileUserDataManager(task.id, onFinished);
    const members = await Promise.all(
      Array.from({ length: 5 }, () => userData.createStandaloneUser()),
    );

    const result = await fanOutNotifications({
      activityId,
      authUserIds: members.map(({ authUserId }) => authUserId),
      category: 'proposalsAndComments',
      chunkSize: 2,
    });

    expect(result.inserted).toBe(5);
  });
});

describe('fanOutToRecipients', () => {
  it('writes each recipient with its own category and action flag', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { outboxRow, payload } = await seedProposalComment(task, onFinished);
    const recorded = await recordProposalCommentActivity({
      idempotencyKey: outboxRow.id,
      ...payload,
    });
    const activityId = recorded!.activity.id;
    const userData = new TestProfileUserDataManager(task.id, onFinished);
    const actor = await userData.createStandaloneUser();
    const watcher = await userData.createStandaloneUser();

    const result = await fanOutToRecipients({
      activityId,
      recipients: [
        {
          authUserId: actor.authUserId,
          category: 'proposalsAndComments',
          actionRequired: true,
        },
        {
          authUserId: watcher.authUserId,
          category: 'thingsYouFollow',
          actionRequired: false,
        },
      ],
    });

    expect(result.inserted).toBe(2);
    const rows = await db
      .select({
        authUserId: notifications.authUserId,
        category: notifications.category,
        actionRequired: notifications.actionRequired,
      })
      .from(notifications)
      .where(eq(notifications.activityId, activityId));
    expect(rows).toEqual(
      expect.arrayContaining([
        {
          authUserId: actor.authUserId,
          category: 'proposalsAndComments',
          actionRequired: true,
        },
        {
          authUserId: watcher.authUserId,
          category: 'thingsYouFollow',
          actionRequired: false,
        },
      ]),
    );
  });
});

describe('listNotifications visibility', () => {
  it('shows a notification whose object type has no visibility rule', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const userData = new TestProfileUserDataManager(task.id, onFinished);
    const recipient = await userData.createStandaloneUser();
    const activity = await recordActivity({
      idempotencyKey: randomUUID(),
      verb: 'test/unregistered',
      draft: {
        actorId: null,
        objectType: 'unregistered',
        objectId: randomUUID(),
        targetType: null,
        targetId: null,
        snapshot: {},
      },
    });
    onFinished(async () => {
      await db.delete(activities).where(eq(activities.id, activity!.id));
    });
    await fanOutNotifications({
      activityId: activity!.id,
      authUserIds: [recipient.authUserId],
      category: 'processUpdates',
    });

    const { items } = await listNotifications({
      authUserId: recipient.authUserId,
    });

    expect(items.map((item) => item.activityId)).toEqual([activity!.id]);
  });
});

describe('notification deliveries', () => {
  it('a recorded delivery removes the notification from the undelivered list', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { setup, outboxRow, payload } = await seedProposalComment(
      task,
      onFinished,
    );
    const recorded = await recordProposalCommentActivity({
      idempotencyKey: outboxRow.id,
      ...payload,
    });
    const activityId = recorded!.activity.id;
    await fanOutNotifications({
      activityId,
      authUserIds: [setup.user.id],
      category: 'proposalsAndComments',
    });

    const before = await listUndeliveredNotifications({
      channel: 'email',
      verb: Events.proposalCommentPosted.name,
      actorId: payload.authorProfileId,
      targetId: payload.proposalId,
    });
    expect(before).toHaveLength(1);

    await recordNotificationDeliveries([
      {
        notificationId: before[0]!.id,
        channel: 'email',
        providerMessageId: 'resend-123',
        status: 'sent',
      },
    ]);

    const after = await listUndeliveredNotifications({
      channel: 'email',
      verb: Events.proposalCommentPosted.name,
      actorId: payload.authorProfileId,
      targetId: payload.proposalId,
    });
    expect(after).toHaveLength(0);

    const deliveries = await db
      .select()
      .from(notificationDeliveries)
      .where(eq(notificationDeliveries.notificationId, before[0]!.id));
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]!.status).toBe('sent');
  });

  it('lists undelivered notifications in id order, so a retry rebuilds the same batch', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { testData, setup, outboxRow, payload } = await seedProposalComment(
      task,
      onFinished,
    );
    const members = await Promise.all(
      Array.from({ length: 4 }, () =>
        testData.createMemberUser({ organization: setup.organization }),
      ),
    );
    const recorded = await recordProposalCommentActivity({
      idempotencyKey: outboxRow.id,
      ...payload,
    });
    const activityId = recorded!.activity.id;
    await fanOutNotifications({
      activityId,
      authUserIds: [setup.user.id, ...members.map((m) => m.authUserId)],
      category: 'proposalsAndComments',
    });

    const undelivered = await listUndeliveredNotifications({
      channel: 'email',
      verb: Events.proposalCommentPosted.name,
      actorId: payload.authorProfileId,
      targetId: payload.proposalId,
    });
    const ids = undelivered.map(({ id }) => id);

    expect(ids).toHaveLength(5);
    expect(ids).toEqual(ids.toSorted());
  });
});

const seedMemberComment = async (
  task: { id: string },
  onFinished: (fn: () => void | Promise<void>) => void,
) => {
  const testData = new TestDecisionsDataManager(task.id, onFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const instance = setup.instance.instance;
  if (!instance.profileId) {
    throw new Error('Seed failed: instance without a profile');
  }
  const member = await testData.createMemberUser({
    organization: { id: setup.organization.id },
    instanceProfileIds: [instance.profileId],
  });
  const memberProfile = await db.query.profiles.findFirst({
    where: { id: member.profileId },
    columns: { name: true },
  });
  if (!memberProfile?.name) {
    throw new Error('Seed failed: member without a profile name');
  }
  const proposal = await testData.createProposal({
    userEmail: setup.userEmail,
    processInstanceId: instance.id,
    proposalData: { title: 'Commented by a member' },
  });
  await setAnonymousParticipation(instance.id);

  const comment = async (isAnonymous: boolean) => {
    if (isAnonymous) {
      await setProcessVisibility({
        input: { processInstanceId: instance.id, isAnonymous: true },
        user: member.user,
      });
    }
    const post = await createPost({
      content: 'A member comment',
      profileId: proposal.profileId,
      proposalId: proposal.id,
      authUserId: member.authUserId,
    });
    const [outboxRow] = await db
      .select()
      .from(eventOutbox)
      .where(sql`${eventOutbox.payload}->>'postId' = ${post.id}`);
    if (!outboxRow) {
      throw new Error('Seed failed: no outbox row for the comment');
    }
    onFinished(async () => {
      await db
        .delete(activities)
        .where(eq(activities.idempotencyKey, outboxRow.id));
      await db.delete(eventOutbox).where(eq(eventOutbox.id, outboxRow.id));
    });
    return recordProposalCommentActivity({
      idempotencyKey: outboxRow.id,
      ...Events.proposalCommentPosted.schema.parse(outboxRow.payload),
    });
  };

  return { setup, instance, member, memberName: memberProfile.name, comment };
};

describe('proposal comment notifications from an anonymous participant', () => {
  it('records the commenter as their participant number', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { instance, member, memberName, comment } = await seedMemberComment(
      task,
      onFinished,
    );

    const recorded = await comment(true);
    const pseudonym = await db.query.processPseudonyms.findFirst({
      where: { profileId: instance.profileId!, authUserId: member.authUserId },
    });

    expect(recorded?.activity.snapshot).toMatchObject({
      commenterName: '',
      participantNumber: pseudonym?.number,
    });
    expect(recorded?.context).toMatchObject({
      commenterName: '',
      participantNumber: pseudonym?.number,
    });
    expect(JSON.stringify(recorded?.activity.snapshot)).not.toContain(
      memberName,
    );
  });

  it('shows a commenter who later turned anonymous as their participant number', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { setup, instance, member, memberName, comment } =
      await seedMemberComment(task, onFinished);

    const recorded = await comment(false);
    await fanOutNotifications({
      activityId: recorded!.activity.id,
      authUserIds: [setup.user.id],
      category: 'proposalsAndComments',
    });
    const visibility = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: member.user,
    });

    const { items } = await listNotifications({ authUserId: setup.user.id });
    const item = items.find(
      (candidate) => candidate.activityId === recorded!.activity.id,
    );

    expect(item?.activity.snapshot).toMatchObject({
      commenterName: '',
      participantNumber: visibility.participantNumber,
    });
    expect(JSON.stringify(item)).not.toContain(memberName);
    expect(item?.activity.actorId).toBeNull();
  });

  it('names an anonymous reply on a decision update by the participant number', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { setup, instance, member } = await seedMemberComment(
      task,
      onFinished,
    );
    const visibility = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: member.user,
    });
    const update = await createPost({
      content: 'An update from the process admin',
      profileId: instance.profileId!,
      attachmentIds: [],
      authUserId: setup.user.id,
    });
    const reply = await createPost({
      content: 'An anonymous reply',
      parentPostId: update.id,
      attachmentIds: [],
      authUserId: member.authUserId,
    });

    const context = await getPostCommentContext({
      postId: reply.id,
      parentPostId: update.id,
      authorProfileId: member.profileId,
    });

    expect(context?.commenter.name).toBe('');
    expect(context?.commenterParticipantNumber).toBe(
      visibility.participantNumber,
    );
  });

  it('redacts a reply notification stored before replies carried the proposal', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { setup, instance, member, memberName } = await seedMemberComment(
      task,
      onFinished,
    );
    const update = await createPost({
      content: 'An update from the process admin',
      profileId: instance.profileId!,
      attachmentIds: [],
      authUserId: setup.user.id,
    });
    const reply = await createPost({
      content: 'A reply before the commenter went anonymous',
      parentPostId: update.id,
      attachmentIds: [],
      authUserId: member.authUserId,
    });
    const activity = await recordActivity({
      idempotencyKey: randomUUID(),
      verb: COMMENT_POSTED,
      draft: {
        actorId: member.profileId,
        objectType: 'post',
        objectId: reply.id,
        targetType: 'post',
        targetId: update.id,
        snapshot: {
          commenterName: memberName,
          commentExcerpt: 'A reply before the commenter went anonymous',
          parentExcerpt: 'An update from the process admin',
          parentPostId: update.id,
          organizationSlug: null,
          decisionSlug: null,
          threadPostId: update.id,
        },
      },
    });
    onFinished(async () => {
      await db.delete(activities).where(eq(activities.id, activity!.id));
    });
    await fanOutNotifications({
      activityId: activity!.id,
      authUserIds: [setup.user.id],
      category: 'proposalsAndComments',
    });
    const visibility = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: member.user,
    });

    const { items } = await listNotifications({ authUserId: setup.user.id });
    const item = items.find(
      (candidate) => candidate.activityId === activity!.id,
    );

    expect(item?.activity.snapshot).toMatchObject({
      commenterName: '',
      participantNumber: visibility.participantNumber,
    });
    expect(item?.activity.actorId).toBeNull();
  });
});
