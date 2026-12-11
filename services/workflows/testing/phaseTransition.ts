import { submitProposal } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { advanceInstancePhase } from '@op/common/testing/helpers';
import { db } from '@op/db/client';
import { ProcessStatus, activities, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

export const seedPhaseTransition = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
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
  if (!member || !author) {
    throw new Error('Seed failed: no member or author');
  }
  const proposal = await testData.createProposal({
    userEmail: author.email,
    processInstanceId: instanceId,
    proposalData: { title: `Shade Trees ${task.id}` },
  });
  await submitProposal({
    data: { proposalId: proposal.id },
    authUserId: author.authUserId,
  });

  await advanceInstancePhase({
    instanceId,
    fromPhaseId: 'initial',
    toPhaseId: 'final',
  });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.phaseTransitioned.name),
        sql`${eventOutbox.payload}->>'processInstanceId' = ${instanceId}`,
      ),
    );
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the phase move');
  }
  const parsed = Events.phaseTransitioned.schema.parse(outboxRow.payload);
  const { transitionHistoryId } = parsed;
  if (!transitionHistoryId) {
    throw new Error('Seed failed: the phase move has no transition id');
  }
  const data = { ...parsed, transitionHistoryId };
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(
        sql`${activities.objectId} = ${data.transitionHistoryId} or ${activities.snapshot}->>'proposalProfileId' = ${proposal.profileId}`,
      );
  });

  return {
    instanceId,
    event: {
      id: outboxRow.id,
      name: Events.phaseTransitioned.name,
      data,
    },
    confirmedEvent: {
      id: `${outboxRow.id}-confirmed`,
      name: Events.manualSelectionsConfirmed.name,
      data,
    },
    member,
    author,
    adminAuthUserId: setup.user.id,
    proposalId: proposal.id,
  };
};
