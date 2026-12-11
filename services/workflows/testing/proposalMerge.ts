import { mergeProposals } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { ProposalStatus, activities, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, inArray, sql } from 'drizzle-orm';

import { deriveIdempotencyKey } from '../src/functions/notifications/deriveIdempotencyKey';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

export const seedProposalMerge = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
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
      proposalData: {
        title: `Shade Trees ${task.id}`,
        description: 'Merges away',
      },
      status: ProposalStatus.SUBMITTED,
    }),
    testData.createProposal({
      userEmail: targetAuthor.email,
      processInstanceId: instanceId,
      proposalData: {
        title: `Riverside Greening ${task.id}`,
        description: 'Survives',
      },
      status: ProposalStatus.SUBMITTED,
    }),
  ]);
  const { relationshipId } = await mergeProposals({
    sourceProposalId: source.id,
    targetProposalId: target.id,
    note: undefined,
    user: setup.user,
  });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.proposalMerged.name),
        sql`${eventOutbox.payload}->>'relationshipId' = ${relationshipId}`,
      ),
    );
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the merge');
  }
  onTestFinished(async () => {
    await db.delete(activities).where(
      inArray(
        activities.idempotencyKey,
        ['source', 'target'].map((audience) =>
          deriveIdempotencyKey(outboxRow.id, audience),
        ),
      ),
    );
  });

  return {
    event: {
      id: outboxRow.id,
      name: Events.proposalMerged.name,
      data: Events.proposalMerged.schema.parse(outboxRow.payload),
    },
    testData,
    relationshipId,
    admin: setup.user,
    sourceAuthor,
    targetAuthor,
    target,
  };
};
