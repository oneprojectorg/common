import { recordModerationVerdict, recordSubmissionRound } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  activities,
  eventOutbox,
  moderationFlags,
  moderationSubmissions,
  users,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

// Through the verdict path, so the event comes from a real outbox row.
export const flagItem = async (
  itemType: 'post' | 'proposal' | 'user',
  itemId: string,
  onTestFinished: OnTestFinished,
) => {
  onTestFinished(async () => {
    await db
      .delete(eventOutbox)
      .where(sql`${eventOutbox.payload}->>'itemId' = ${itemId}`);
    await db.delete(moderationFlags).where(eq(moderationFlags.itemId, itemId));
    await db
      .delete(moderationSubmissions)
      .where(eq(moderationSubmissions.itemId, itemId));
  });
  const roundId = randomUUID();
  await recordSubmissionRound(itemType, itemId, roundId, ['text']);
  const { flag } = await recordModerationVerdict({
    itemType,
    itemId,
    roundId,
    verdict: 'flagged',
    reason: 'hate',
  });
  if (!flag) {
    throw new Error('Seed failed: the verdict created no flag');
  }

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.contentFlagged.name),
        sql`${eventOutbox.payload}->>'itemId' = ${itemId}`,
      ),
    );
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the flag');
  }
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, outboxRow.id));
  });

  return {
    flagId: flag.id,
    event: {
      id: outboxRow.id,
      name: Events.contentFlagged.name,
      data: Events.contentFlagged.schema.parse(outboxRow.payload),
    },
  };
};

export const seedFlaggedProposal = async (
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

  const flagged = await flagItem('proposal', proposal.id, onTestFinished);
  return { ...flagged, admin: setup.user, author, proposal };
};

export const readUserId = async (authUserId: string) => {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.authUserId, authUserId))
    .limit(1);
  if (!row) {
    throw new Error('Seed failed: no users row');
  }
  return row.id;
};
