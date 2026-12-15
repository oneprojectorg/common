import {
  fanOutToRecipients,
  listTransitionProposalIds,
  phaseTransitionedVerb,
  proposalAdvancedVerb,
  recordVerbActivity,
  revertPhase,
} from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProcessStatus,
  activities,
  eventOutbox,
  notifications,
  objectsInStorage,
  profiles,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, inArray, sql } from 'drizzle-orm';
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

async function seedPhaseMove(
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
  });
  const instanceId = setup.instance.instance.id;
  const [member, author] = await Promise.all(
    [0, 1].map(() =>
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [setup.instance.profileId],
      }),
    ),
  );
  const proposal = await testData.createProposal({
    userEmail: author!.email,
    processInstanceId: instanceId,
    proposalData: { title: `Shade Trees ${task.id}` },
  });
  const authorCaller = await createAuthenticatedCaller(author!.email);
  await authorCaller.decision.submitProposal({ proposalId: proposal.id });

  const adminCaller = await createAuthenticatedCaller(setup.userEmail);
  await adminCaller.decision.transitionFromPhase({ instanceId });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.phaseTransitioned.name),
        sql`${eventOutbox.payload}->>'processInstanceId' = ${instanceId}`,
      ),
    );
  const { transitionHistoryId } = Events.phaseTransitioned.schema.parse(
    outboxRow!.payload,
  );
  if (!transitionHistoryId) {
    throw new Error('Seed failed: the outbox row has no transition id');
  }
  const payload = { transitionHistoryId };

  const idempotencyKeys: string[] = [];
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(inArray(activities.idempotencyKey, idempotencyKeys));
  });

  const phaseKey = randomUUID();
  idempotencyKeys.push(phaseKey);
  const phase = await recordVerbActivity({
    definition: phaseTransitionedVerb,
    payload,
    idempotencyKey: phaseKey,
  });
  await fanOutToRecipients({
    activityId: phase!.activity.id,
    recipients: await phaseTransitionedVerb.resolveRecipients(
      phase!.context,
      payload,
    ),
  });

  for (const proposalId of await listTransitionProposalIds(
    transitionHistoryId,
  )) {
    const advancePayload = {
      transitionHistoryId,
      proposalId,
    };
    const advanceKey = randomUUID();
    idempotencyKeys.push(advanceKey);
    const advance = await recordVerbActivity({
      definition: proposalAdvancedVerb,
      payload: advancePayload,
      idempotencyKey: advanceKey,
    });
    await fanOutToRecipients({
      activityId: advance!.activity.id,
      recipients: await proposalAdvancedVerb.resolveRecipients(
        advance!.context,
        advancePayload,
      ),
    });
  }

  const [decision] = await db
    .select({ slug: profiles.slug })
    .from(profiles)
    .where(eq(profiles.id, setup.instance.profileId));

  return {
    instanceId,
    decisionProfileId: setup.instance.profileId,
    phaseActivityId: phase!.activity.id,
    decisionPath: `/decisions/${decision!.slug}`,
    proposalPath: `/decisions/${decision!.slug}/proposal/${proposal.profileId}`,
    member: member!,
    adminCaller,
    authorCaller,
    memberCaller: await createAuthenticatedCaller(member!.email),
  };
}

describe('notifications for phase moves', () => {
  it('tells participants about the move and authors about their proposal', async ({
    task,
    onTestFinished,
  }) => {
    const {
      adminCaller,
      authorCaller,
      memberCaller,
      decisionPath,
      proposalPath,
      phaseActivityId,
      member,
    } = await seedPhaseMove(task, onTestFinished);

    const memberItems = (await memberCaller.notifications.list({})).items;
    expect(memberItems).toHaveLength(1);
    expect(memberItems[0]).toMatchObject({
      verb: Events.phaseTransitioned.name,
      snapshot: {
        fromPhaseName: expect.any(String),
        toPhaseName: expect.any(String),
      },
      href: decisionPath,
    });

    const authorItems = (await authorCaller.notifications.list({})).items;
    expect(authorItems.map(({ verb }) => verb).sort()).toEqual([
      Events.phaseTransitioned.name,
      'proposal/advanced',
    ]);
    expect(
      authorItems.find(({ verb }) => verb === 'proposal/advanced'),
    ).toMatchObject({
      snapshot: { proposalTitle: `Shade Trees ${task.id}` },
      href: proposalPath,
    });

    expect((await adminCaller.notifications.list({})).items).toEqual([]);
    const [memberRow] = await db
      .select({ category: notifications.category })
      .from(notifications)
      .where(
        and(
          eq(notifications.activityId, phaseActivityId),
          eq(notifications.authUserId, member.authUserId),
        ),
      );
    expect(memberRow?.category).toBe('processUpdates');
  });

  it('shows the decision cover as it is now on both rows', async ({
    task,
    onTestFinished,
  }) => {
    const { authorCaller, decisionProfileId } = await seedPhaseMove(
      task,
      onTestFinished,
    );
    const coverName = `notification-cover/${task.id}`;
    const [cover] = await db
      .insert(objectsInStorage)
      .values({ bucketId: 'assets', name: coverName })
      .returning();
    await db
      .update(profiles)
      .set({ headerImageId: cover!.id })
      .where(eq(profiles.id, decisionProfileId));

    const { items } = await authorCaller.notifications.list({});

    expect(items.map(({ subjectImage }) => subjectImage)).toEqual([
      { kind: 'cover', image: { id: cover!.id, name: coverName } },
      { kind: 'cover', image: { id: cover!.id, name: coverName } },
    ]);
    expect(items.map(({ actor }) => actor)).toEqual([null, null]);
  });

  it('leaves out both rows once the move is reverted', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, authorCaller } = await seedPhaseMove(
      task,
      onTestFinished,
    );

    await revertPhase({ instanceId, fromPhaseId: 'final' });

    expect((await authorCaller.notifications.list({})).items).toEqual([]);
  });
});
