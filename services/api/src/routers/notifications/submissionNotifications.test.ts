import {
  fanOutToRecipients,
  getNotificationChannels,
  getNotificationChannelsForSource,
  proposalSubmittedVerb,
  recordVerbActivity,
} from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProposalStatus,
  activities,
  eventOutbox,
  notifications,
  profiles,
  proposals,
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

async function seedSubmissionRow(
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const [author, coauthor, stranger] = await Promise.all(
    [0, 1, 2].map(() =>
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [setup.instance.profileId],
      }),
    ),
  );
  const draft = await testData.createProposal({
    userEmail: author!.email,
    processInstanceId: setup.instance.instance.id,
    proposalData: { title: `Shade Trees ${task.id}` },
  });
  await testData.grantProfileAccess(
    draft.profileId,
    coauthor!.authUserId,
    coauthor!.email,
    false,
  );
  const authorCaller = await createAuthenticatedCaller(author!.email);
  await authorCaller.decision.submitProposal({ proposalId: draft.id });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.proposalSubmitted.name),
        sql`${eventOutbox.payload}->>'proposalId' = ${draft.id}`,
      ),
    );
  const payload = Events.proposalSubmitted.schema.parse(outboxRow!.payload);
  const idempotencyKey = randomUUID();
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, idempotencyKey));
  });
  const recorded = await recordVerbActivity({
    definition: proposalSubmittedVerb,
    payload,
    idempotencyKey,
  });
  await fanOutToRecipients({
    activityId: recorded!.activity.id,
    recipients: await proposalSubmittedVerb.resolveRecipients(
      recorded!.context,
      payload,
    ),
  });

  const [decision] = await db
    .select({ slug: profiles.slug })
    .from(profiles)
    .where(eq(profiles.id, setup.instance.profileId));

  return {
    draft,
    activityId: recorded!.activity.id,
    proposalPath: `/decisions/${decision!.slug}/proposal/${draft.profileId}`,
    admin: setup.user,
    authorCaller,
    coauthorCaller: await createAuthenticatedCaller(coauthor!.email),
    adminCaller: await createAuthenticatedCaller(setup.userEmail),
    strangerCaller: await createAuthenticatedCaller(stranger!.email),
  };
}

describe('notifications for submitted proposals', () => {
  it('tells the collaborators and the decision admins', async ({
    task,
    onTestFinished,
  }) => {
    const {
      authorCaller,
      coauthorCaller,
      adminCaller,
      strangerCaller,
      proposalPath,
      activityId,
      admin,
    } = await seedSubmissionRow(task, onTestFinished);

    const pages = await Promise.all(
      [authorCaller, coauthorCaller, adminCaller].map((caller) =>
        caller.notifications.list({}),
      ),
    );

    for (const page of pages) {
      expect(page.items).toHaveLength(1);
      expect(page.items[0]).toMatchObject({
        verb: Events.proposalSubmitted.name,
        snapshot: { proposalTitle: `Shade Trees ${task.id}` },
        href: proposalPath,
      });
    }
    expect((await strangerCaller.notifications.list({})).items).toEqual([]);
    const [adminRow] = await db
      .select({ category: notifications.category })
      .from(notifications)
      .where(
        and(
          eq(notifications.activityId, activityId),
          eq(notifications.authUserId, admin.id),
        ),
      );
    expect(adminRow?.category).toBe('processUpdates');
  });

  it('leaves out a submission that went back to draft', async ({
    task,
    onTestFinished,
  }) => {
    const { draft, authorCaller } = await seedSubmissionRow(
      task,
      onTestFinished,
    );

    // Stands in for unsubmitDevelopedProposal, which needs a developed proposal.
    await db
      .update(proposals)
      .set({ status: ProposalStatus.DRAFT })
      .where(eq(proposals.id, draft.id));

    expect((await authorCaller.notifications.list({})).items).toEqual([]);
  });

  it("names the admins' bells when a submission goes back to draft", async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('REALTIME_CHANNEL_SECRET', 'test-channel-secret');
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const { draft, admin } = await seedSubmissionRow(task, onTestFinished);

    const bells = await getNotificationChannelsForSource({
      type: 'proposalSubmission',
      ids: [draft.id],
    });

    expect(bells).toEqual(
      expect.arrayContaining(
        getNotificationChannels({ authUserIds: [admin.id] }),
      ),
    );
  });
});
