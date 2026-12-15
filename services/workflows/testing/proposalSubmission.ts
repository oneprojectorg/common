import { submitProposal } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

export const seedProposalSubmission = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
  { adminCollaborates = false }: { adminCollaborates?: boolean } = {},
) => {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const author = await testData.createMemberUser({
    organization: setup.organization,
    instanceProfileIds: [setup.instance.profileId],
  });
  const draft = await testData.createProposal({
    userEmail: author.email,
    processInstanceId: setup.instance.instance.id,
    proposalData: { title: `Shade Trees ${task.id}` },
  });
  if (adminCollaborates) {
    await testData.grantProfileAccess(
      draft.profileId,
      setup.user.id,
      setup.userEmail,
      false,
    );
  }
  await submitProposal({
    data: { proposalId: draft.id },
    authUserId: author.authUserId,
  });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.proposalSubmitted.name),
        sql`${eventOutbox.payload}->>'proposalId' = ${draft.id}`,
      ),
    );
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the submission');
  }
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, outboxRow.id));
  });

  return {
    event: {
      id: outboxRow.id,
      name: Events.proposalSubmitted.name,
      data: Events.proposalSubmitted.schema.parse(outboxRow.payload),
    },
    proposalId: draft.id,
    admin: setup.user,
    author,
  };
};
