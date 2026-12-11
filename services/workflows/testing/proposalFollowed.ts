import { addProfileRelationship } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProposalStatus,
  activities,
  eventOutbox,
  proposals,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

export const seedSubmittedProposal = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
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
  const proposal = await testData.createProposal({
    userEmail: author.email,
    processInstanceId: setup.instance.instance.id,
    proposalData: { title: `Shade Trees ${task.id}` },
  });
  await db
    .update(proposals)
    .set({ status: ProposalStatus.SUBMITTED })
    .where(eq(proposals.id, proposal.id));
  onTestFinished(async () => {
    await db.delete(activities).where(eq(activities.targetId, proposal.id));
  });

  return { admin: setup.user, author, proposal };
};

// Through the follow service, so the event comes from a real outbox row.
export const followProposal = async ({
  authUserId,
  proposalProfileId,
}: {
  authUserId: string;
  proposalProfileId: string;
}) => {
  await addProfileRelationship({
    targetProfileId: proposalProfileId,
    relationshipType: 'following',
    authUserId,
  });
  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.proposalFollowed.name),
        sql`${eventOutbox.payload}->>'proposalProfileId' = ${proposalProfileId}`,
      ),
    )
    .orderBy(sql`${eventOutbox.createdAt} desc`)
    .limit(1);
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the follow');
  }
  return {
    id: outboxRow.id,
    name: Events.proposalFollowed.name,
    data: Events.proposalFollowed.schema.parse(outboxRow.payload),
  };
};
