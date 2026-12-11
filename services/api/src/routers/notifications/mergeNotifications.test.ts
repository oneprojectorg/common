import {
  detachProposalForModeration,
  fanOutToRecipients,
  getNotificationChannels,
  getNotificationChannelsForSource,
  proposalMergedVerb,
  recordVerbActivity,
  unmergeProposal,
} from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProposalStatus,
  activities,
  eventOutbox,
  profiles,
} from '@op/db/schema';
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

async function seedMergeRows(
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const instanceId = setup.instance.instance.id;
  const [sourceAuthor, targetAuthor] = await Promise.all([
    testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    }),
    testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    }),
  ]);
  const [source, target] = await Promise.all([
    testData.createProposal({
      userEmail: sourceAuthor.email,
      processInstanceId: instanceId,
      proposalData: { title: 'Shade Trees', description: 'Merges away' },
      status: ProposalStatus.SUBMITTED,
    }),
    testData.createProposal({
      userEmail: targetAuthor.email,
      processInstanceId: instanceId,
      proposalData: { title: 'Riverside Greening', description: 'Survives' },
      status: ProposalStatus.SUBMITTED,
    }),
  ]);
  const adminCaller = await createAuthenticatedCaller(setup.userEmail);
  await adminCaller.decision.mergeProposals({
    sourceProposalId: source.id,
    targetProposalId: target.id,
  });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.proposalMerged.name),
        sql`${eventOutbox.payload}->>'actorAuthUserId' = ${setup.user.id}`,
      ),
    );
  const event = Events.proposalMerged.schema.parse(outboxRow!.payload);
  const keys: Array<string> = [];
  onTestFinished(async () => {
    await db.delete(activities).where(inArray(activities.idempotencyKey, keys));
  });
  for (const audience of ['source', 'target'] as const) {
    const payload = { ...event, audience };
    const idempotencyKey = randomUUID();
    keys.push(idempotencyKey);
    const recorded = await recordVerbActivity({
      definition: proposalMergedVerb,
      payload,
      idempotencyKey,
    });
    await fanOutToRecipients({
      activityId: recorded!.activity.id,
      recipients: await proposalMergedVerb.resolveRecipients(
        recorded!.context,
        payload,
      ),
    });
  }

  const [decision] = await db
    .select({ slug: profiles.slug })
    .from(profiles)
    .where(eq(profiles.id, setup.instance.profileId));

  return {
    setup,
    sourceAuthor,
    targetAuthor,
    adminCaller,
    source,
    targetPath: `/decisions/${decision!.slug}/proposal/${target.profileId}`,
    sourceCaller: await createAuthenticatedCaller(sourceAuthor.email),
    targetCaller: await createAuthenticatedCaller(targetAuthor.email),
  };
}

describe('notifications for merged proposals', () => {
  it('tells each side of the merge its own version', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, sourceCaller, targetCaller, targetPath } =
      await seedMergeRows(task, onTestFinished);

    const [sourcePage, targetPage, adminPage] = await Promise.all([
      sourceCaller.notifications.list({}),
      targetCaller.notifications.list({}),
      adminCaller.notifications.list({}),
    ]);

    expect(sourcePage.items).toHaveLength(1);
    expect(sourcePage.items[0]).toMatchObject({
      verb: Events.proposalMerged.name,
      snapshot: {
        audience: 'source',
        sourceTitle: 'Shade Trees',
        targetTitle: 'Riverside Greening',
      },
      href: targetPath,
    });
    expect(targetPage.items).toHaveLength(1);
    expect(targetPage.items[0]).toMatchObject({
      snapshot: { audience: 'target' },
      href: targetPath,
    });
    expect(adminPage.items).toEqual([]);
  });

  it('leaves out a merge that was undone', async ({ task, onTestFinished }) => {
    const { adminCaller, source, sourceCaller, targetCaller } =
      await seedMergeRows(task, onTestFinished);

    await adminCaller.decision.unmergeProposal({ sourceProposalId: source.id });

    expect((await sourceCaller.notifications.list({})).items).toEqual([]);
    expect((await targetCaller.notifications.list({})).items).toEqual([]);
  });

  it('names the bells of both sides when the merge is undone', async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('REALTIME_CHANNEL_SECRET', 'test-channel-secret');
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const { setup, source, sourceAuthor, targetAuthor } = await seedMergeRows(
      task,
      onTestFinished,
    );

    const { relationshipId } = await unmergeProposal({
      sourceProposalId: source.id,
      user: setup.user,
    });

    const bells = await getNotificationChannelsForSource({
      type: 'proposalMerge',
      ids: [relationshipId],
    });
    expect([...bells].sort()).toEqual(
      getNotificationChannels({
        authUserIds: [sourceAuthor.authUserId, targetAuthor.authUserId],
      }).sort(),
    );
  });

  it('leaves out a merge whose source was taken down for moderation', async ({
    task,
    onTestFinished,
  }) => {
    const { source, sourceCaller, targetCaller } = await seedMergeRows(
      task,
      onTestFinished,
    );

    await detachProposalForModeration({ proposalId: source.id });

    expect((await sourceCaller.notifications.list({})).items).toEqual([]);
    expect((await targetCaller.notifications.list({})).items).toEqual([]);
  });
});
