import {
  createAutomatedFlag,
  decisionUpdatePostedVerb,
  fanOutToRecipients,
  recordVerbActivity,
} from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProcessStatus,
  activities,
  eventOutbox,
  moderationFlags,
  notifications,
  processInstances,
  profiles,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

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

async function seedUpdateRow(
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
  });
  const [member, submitter, stranger] = await Promise.all([
    testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    }),
    testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    }),
    testData.createMemberUser({ organization: setup.organization }),
  ]);
  await testData.createProposal({
    userEmail: submitter!.email,
    processInstanceId: setup.instance.instance.id,
    proposalData: { title: `Shade Trees ${task.id}` },
  });

  const adminCaller = await createAuthenticatedCaller(setup.userEmail);
  const post = await adminCaller.posts.createPost({
    content: 'The ballot opens on Monday.',
    profileId: setup.instance.profileId,
  });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.decisionUpdatePosted.name),
        sql`${eventOutbox.payload}->>'postId' = ${post.id}`,
      ),
    );
  onTestFinished(async () => {
    await db.delete(eventOutbox).where(eq(eventOutbox.id, outboxRow!.id));
  });
  const payload = Events.decisionUpdatePosted.schema.parse(outboxRow!.payload);
  const idempotencyKey = randomUUID();
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, idempotencyKey));
  });
  const recorded = await recordVerbActivity({
    definition: decisionUpdatePostedVerb,
    payload,
    idempotencyKey,
  });
  await fanOutToRecipients({
    activityId: recorded!.activity.id,
    recipients: await decisionUpdatePostedVerb.resolveRecipients(
      recorded!.context,
      payload,
    ),
  });

  const [decision] = await db
    .select({ slug: profiles.slug })
    .from(profiles)
    .where(eq(profiles.id, setup.instance.profileId));

  return {
    postId: post.id,
    instanceId: setup.instance.instance.id,
    activityId: recorded!.activity.id,
    updatesPath: `/decisions/${decision!.slug}?panel=updates`,
    member: member!,
    adminCaller,
    memberCaller: await createAuthenticatedCaller(member!.email),
    submitterCaller: await createAuthenticatedCaller(submitter!.email),
    strangerCaller: await createAuthenticatedCaller(stranger!.email),
  };
}

describe('notifications for decision updates', () => {
  it('tells every participant except the author', async ({
    task,
    onTestFinished,
  }) => {
    const {
      adminCaller,
      memberCaller,
      submitterCaller,
      strangerCaller,
      updatesPath,
      activityId,
      member,
    } = await seedUpdateRow(task, onTestFinished);

    const pages = await Promise.all(
      [memberCaller, submitterCaller].map((caller) =>
        caller.notifications.list({}),
      ),
    );

    for (const page of pages) {
      expect(page.items).toHaveLength(1);
      expect(page.items[0]).toMatchObject({
        verb: Events.decisionUpdatePosted.name,
        snapshot: {
          updateExcerpt: 'The ballot opens on Monday.',
          processName: expect.any(String),
        },
        href: updatesPath,
      });
    }
    expect((await adminCaller.notifications.list({})).items).toEqual([]);
    expect((await strangerCaller.notifications.list({})).items).toEqual([]);
    const [memberRow] = await db
      .select({ category: notifications.category })
      .from(notifications)
      .where(
        and(
          eq(notifications.activityId, activityId),
          eq(notifications.authUserId, member.authUserId),
        ),
      );
    expect(memberRow?.category).toBe('processUpdates');
  });

  it('leaves out an update that moderation hides', async ({
    task,
    onTestFinished,
  }) => {
    const { postId, memberCaller } = await seedUpdateRow(task, onTestFinished);
    const { flag } = await createAutomatedFlag({
      itemType: 'post',
      itemId: postId,
    });
    onTestFinished(async () => {
      await db.delete(moderationFlags).where(eq(moderationFlags.id, flag.id));
    });

    expect((await memberCaller.notifications.list({})).items).toEqual([]);
  });

  it('leaves out an update in a decision that went back to draft', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, memberCaller } = await seedUpdateRow(
      task,
      onTestFinished,
    );

    await db
      .update(processInstances)
      .set({ status: ProcessStatus.DRAFT })
      .where(eq(processInstances.id, instanceId));

    expect((await memberCaller.notifications.list({})).items).toEqual([]);
  });
});
