import {
  RejectionReason,
  fanOutToRecipients,
  getNotificationChannels,
  getNotificationChannelsForSource,
  proposalRejectedVerb,
  recordVerbActivity,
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
import { and, eq, sql } from 'drizzle-orm';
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

async function seedRejectionRow(
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const author = await testData.createMemberUser({
    organization: setup.organization,
    instanceProfileIds: [setup.instance.profileId],
  });
  const proposal = await testData.createProposal({
    userEmail: author.email,
    processInstanceId: setup.instance.instance.id,
    proposalData: {
      title: `Shade Trees ${task.id}`,
      description: 'Did not advance',
    },
    status: ProposalStatus.SUBMITTED,
  });
  const adminCaller = await createAuthenticatedCaller(setup.userEmail);
  await adminCaller.decision.rejectProposal({
    proposalId: proposal.id,
    reason: RejectionReason.OFF_TOPIC,
    note: 'Resubmit it in the mobility round.',
  });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.proposalRejected.name),
        sql`${eventOutbox.payload}->>'proposalId' = ${proposal.id}`,
      ),
    );
  const payload = Events.proposalRejected.schema.parse(outboxRow!.payload);
  const idempotencyKey = randomUUID();
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, idempotencyKey));
  });
  const recorded = await recordVerbActivity({
    definition: proposalRejectedVerb,
    payload,
    idempotencyKey,
  });
  await fanOutToRecipients({
    activityId: recorded!.activity.id,
    recipients: await proposalRejectedVerb.resolveRecipients(
      recorded!.context,
      payload,
    ),
  });

  const [decision] = await db
    .select({ slug: profiles.slug })
    .from(profiles)
    .where(eq(profiles.id, setup.instance.profileId));

  return {
    author,
    adminCaller,
    proposal,
    proposalPath: `/decisions/${decision!.slug}/proposal/${proposal.profileId}`,
    authorCaller: await createAuthenticatedCaller(author.email),
  };
}

describe('notifications for rejected proposals', () => {
  it('tells the author with the reason and the note', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, authorCaller, proposalPath } = await seedRejectionRow(
      task,
      onTestFinished,
    );

    const [authorPage, adminPage] = await Promise.all([
      authorCaller.notifications.list({}),
      adminCaller.notifications.list({}),
    ]);

    expect(authorPage.items).toHaveLength(1);
    expect(authorPage.items[0]).toMatchObject({
      verb: Events.proposalRejected.name,
      snapshot: {
        proposalTitle: `Shade Trees ${task.id}`,
        reason: RejectionReason.OFF_TOPIC,
        noteExcerpt: 'Resubmit it in the mobility round.',
      },
      href: proposalPath,
    });
    expect(adminPage.items).toEqual([]);
  });

  it('leaves out a rejection that was undone', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, authorCaller, proposal } = await seedRejectionRow(
      task,
      onTestFinished,
    );

    await adminCaller.decision.unrejectProposal({ proposalId: proposal.id });

    expect((await authorCaller.notifications.list({})).items).toEqual([]);
  });

  it("names the author's bell when the rejection is undone", async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('REALTIME_CHANNEL_SECRET', 'test-channel-secret');
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const { author, adminCaller, proposal } = await seedRejectionRow(
      task,
      onTestFinished,
    );

    await adminCaller.decision.unrejectProposal({ proposalId: proposal.id });

    await expect(
      getNotificationChannelsForSource({
        type: 'proposalRejection',
        ids: [proposal.id],
      }),
    ).resolves.toEqual(
      getNotificationChannels({ authUserIds: [author.authUserId] }),
    );
  });
});
