import { submitManualSelection, submitProposal } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { advanceInstancePhase } from '@op/common/testing/helpers';
import { db } from '@op/db/client';
import {
  ProcessStatus,
  activities,
  decisionTransitionProposals,
  eventOutbox,
  stateTransitionHistory,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, inArray, or, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

// One proposal is selected with an award, one is not; the admin confirms.
export const seedResultsNotified = async (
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
  const [member, selectedAuthor, otherAuthor] = await Promise.all(
    [0, 1, 2].map(() =>
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [setup.instance.profileId],
      }),
    ),
  );
  if (!member || !selectedAuthor || !otherAuthor) {
    throw new Error('Seed failed: missing a member or an author');
  }
  const [selected, other] = await Promise.all(
    [selectedAuthor, otherAuthor].map(async (author, index) => {
      const proposal = await testData.createProposal({
        userEmail: author.email,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal ${index} ${task.id}` },
      });
      await submitProposal({
        data: { proposalId: proposal.id },
        authUserId: author.authUserId,
      });
      return proposal;
    }),
  );
  if (!selected || !other) {
    throw new Error('Seed failed: missing a proposal');
  }

  await advanceInstancePhase({
    instanceId,
    fromPhaseId: 'initial',
    toPhaseId: 'final',
  });
  await db
    .delete(decisionTransitionProposals)
    .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
  // Another person advanced; the admin only confirms, and announces.
  await db
    .update(stateTransitionHistory)
    .set({ selectionConfirmedAt: null, triggeredByProfileId: member.profileId })
    .where(eq(stateTransitionHistory.processInstanceId, instanceId));

  await submitManualSelection({
    processInstanceId: instanceId,
    proposalIds: [selected.id],
    allocations: [{ proposalId: selected.id, amount: 2500 }],
    resultNotifications: {
      selected: 'You were selected',
      notSelected: 'Not this round',
    },
    user: setup.user,
  });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.decisionResultsNotified.name),
        sql`${eventOutbox.payload}->>'processInstanceId' = ${instanceId}`,
      ),
    );
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the results');
  }
  const data = Events.decisionResultsNotified.schema.parse(outboxRow.payload);
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(
        or(
          eq(activities.objectId, data.transitionHistoryId),
          inArray(activities.targetId, [selected.id, other.id]),
        ),
      );
  });

  return {
    instanceId,
    event: {
      id: outboxRow.id,
      name: Events.decisionResultsNotified.name,
      data,
    },
    admin: setup.user,
    member,
    selectedAuthor,
    otherAuthor,
  };
};
