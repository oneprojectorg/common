import { RejectionReason, rejectProposal, unrejectProposal } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { ProposalStatus, activities, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

export const seedProposalRejection = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const [author, coauthor] = await Promise.all([
    testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    }),
    testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    }),
  ]);
  const proposal = await testData.createProposal({
    userEmail: author.email,
    processInstanceId: setup.instance.instance.id,
    proposalData: {
      title: `Shade Trees ${task.id}`,
      description: 'Did not advance',
    },
    status: ProposalStatus.SUBMITTED,
  });
  await testData.grantProfileAccess(
    proposal.profileId,
    coauthor.authUserId,
    coauthor.email,
    false,
  );
  await rejectProposal({
    proposalId: proposal.id,
    reason: RejectionReason.INELIGIBLE,
    note: 'Outside the fund area.',
    user: setup.user,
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
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the rejection');
  }
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, outboxRow.id));
  });

  return {
    event: {
      id: outboxRow.id,
      name: Events.proposalRejected.name,
      data: Events.proposalRejected.schema.parse(outboxRow.payload),
    },
    undo: () => unrejectProposal({ proposalId: proposal.id, user: setup.user }),
    testData,
    proposal,
    admin: setup.user,
    adminEmail: setup.userEmail,
    authors: [author, coauthor],
  };
};
