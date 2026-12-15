import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  EntityType,
  ProcessStatus,
  activities,
  eventOutbox,
  notificationDeliveries,
  notifications,
  objectsInStorage,
  processInstances,
  profiles,
  proposals,
} from '@op/db/schema';
import { Events } from '@op/events';
import { eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, onTestFinished } from 'vitest';

import { createPost } from '../posts/createPost';
import { fanOutNotifications } from './fanOutNotifications';
import { fanOutToRecipients } from './fanOutToRecipients';
import { listNotifications } from './listNotifications';
import {
  listUndeliveredNotifications,
  recordNotificationDeliveries,
} from './notificationDeliveries';
import { recordActivity } from './recordActivity';
import { recordProposalCommentActivity } from './recordProposalCommentActivity';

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

describe('listNotifications actor', () => {
  it('returns the actor profile as it is now, not as it was at the event', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const userData = new TestProfileUserDataManager(task.id, onFinished);
    const recipient = await userData.createStandaloneUser();
    const actor = await userData.createStandaloneUser();
    const activity = await recordActivity({
      idempotencyKey: randomUUID(),
      verb: 'test/unregistered',
      draft: {
        actorId: actor.userProfileId,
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

    const [avatar] = await db
      .insert(objectsInStorage)
      .values({ bucketId: 'assets', name: `notification-actor/${task.id}` })
      .returning();
    await db
      .update(profiles)
      .set({ name: 'Renamed Actor', avatarImageId: avatar!.id })
      .where(eq(profiles.id, actor.userProfileId));

    const { items } = await listNotifications({
      authUserId: recipient.authUserId,
    });

    expect(items[0]?.actor).toEqual({
      id: actor.userProfileId,
      name: 'Renamed Actor',
      avatarImage: { id: avatar!.id, name: `notification-actor/${task.id}` },
    });
  });

  it('returns a null actor when the activity has none', async ({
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

    expect(items[0]?.actor).toBeNull();
  });
});

const seedSubject = async (
  task: { id: string },
  onFinished: (fn: () => void | Promise<void>) => void,
) => {
  const userData = new TestProfileUserDataManager(task.id, onFinished);
  const recipient = await userData.createStandaloneUser();
  const [cover] = await db
    .insert(objectsInStorage)
    .values({ bucketId: 'assets', name: `notification-cover/${task.id}` })
    .returning();
  const [decisionProfile] = await db
    .insert(profiles)
    .values({
      type: EntityType.DECISION,
      name: 'Neighbourhood Fund',
      slug: `notification-decision-${randomUUID()}`,
      headerImageId: cover!.id,
    })
    .returning();
  const [proposalProfile] = await db
    .insert(profiles)
    .values({
      type: EntityType.PROPOSAL,
      name: 'Shade trees',
      slug: `notification-proposal-${randomUUID()}`,
    })
    .returning();
  const [instance] = await db
    .insert(processInstances)
    .values({
      name: 'Neighbourhood Fund',
      instanceData: {},
      ownerProfileId: recipient.userProfileId,
      profileId: decisionProfile!.id,
      status: ProcessStatus.PUBLISHED,
    })
    .returning();
  const [proposal] = await db
    .insert(proposals)
    .values({
      processInstanceId: instance!.id,
      proposalData: {},
      submittedByProfileId: recipient.userProfileId,
      profileId: proposalProfile!.id,
    })
    .returning();
  const newCoverName = `notification-cover-new/${task.id}`;
  const [newCover] = await db
    .insert(objectsInStorage)
    .values({ bucketId: 'assets', name: newCoverName })
    .returning();
  const activityIds: string[] = [];

  onFinished(async () => {
    await db.delete(activities).where(inArray(activities.id, activityIds));
    await db.delete(proposals).where(eq(proposals.id, proposal!.id));
    await db
      .delete(processInstances)
      .where(eq(processInstances.id, instance!.id));
    await db
      .delete(profiles)
      .where(inArray(profiles.id, [decisionProfile!.id, proposalProfile!.id]));
  });

  const notify = async (target: { type: string; id: string }) => {
    const activity = await recordActivity({
      idempotencyKey: randomUUID(),
      verb: 'test/unregistered',
      draft: {
        actorId: null,
        objectType: 'unregistered',
        objectId: randomUUID(),
        targetType: target.type,
        targetId: target.id,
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

  const changeCover = () =>
    db
      .update(profiles)
      .set({ headerImageId: newCover!.id })
      .where(eq(profiles.id, decisionProfile!.id));

  return {
    recipient,
    decisionProfile: decisionProfile!,
    instance: instance!,
    proposal: proposal!,
    newCover: { id: newCover!.id, name: newCoverName },
    notify,
    changeCover,
  };
};

describe('listNotifications subject image', () => {
  type Seeded = Awaited<ReturnType<typeof seedSubject>>;

  it.for([
    {
      targetType: 'decision',
      getTargetId: (seeded: Seeded) => seeded.decisionProfile.id,
    },
    {
      targetType: 'processInstance',
      getTargetId: (seeded: Seeded) => seeded.instance.id,
    },
    {
      targetType: 'proposal',
      getTargetId: (seeded: Seeded) => seeded.proposal.id,
    },
  ])(
    'returns the current cover of the decision behind a $targetType target',
    async (
      { targetType, getTargetId },
      { task, onTestFinished: onFinished },
    ) => {
      const seeded = await seedSubject(task, onFinished);
      await seeded.notify({ type: targetType, id: getTargetId(seeded) });
      await seeded.changeCover();

      const { items } = await listNotifications({
        authUserId: seeded.recipient.authUserId,
      });

      expect(items[0]?.subjectImage).toEqual({
        kind: 'cover',
        image: seeded.newCover,
      });
    },
  );

  it('returns the current logo of a profile target', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const seeded = await seedSubject(task, onFinished);
    await seeded.notify({ type: 'profile', id: seeded.decisionProfile.id });
    await db
      .update(profiles)
      .set({ avatarImageId: seeded.newCover.id })
      .where(eq(profiles.id, seeded.decisionProfile.id));

    const { items } = await listNotifications({
      authUserId: seeded.recipient.authUserId,
    });

    expect(items[0]?.subjectImage).toEqual({
      kind: 'logo',
      image: seeded.newCover,
    });
  });

  it('returns no subject image when the target has no image', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const seeded = await seedSubject(task, onFinished);
    await seeded.notify({ type: 'profile', id: seeded.decisionProfile.id });

    const { items } = await listNotifications({
      authUserId: seeded.recipient.authUserId,
    });

    expect(items[0]?.subjectImage).toBeNull();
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
