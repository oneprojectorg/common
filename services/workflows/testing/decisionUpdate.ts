import { createPost } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { ProcessStatus, activities, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

export const seedDecisionUpdate = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
  { status = ProcessStatus.PUBLISHED }: { status?: ProcessStatus } = {},
) => {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status,
  });
  const member = await testData.createMemberUser({
    organization: setup.organization,
    instanceProfileIds: [setup.instance.profileId],
  });
  const post = await createPost({
    content: `The ballot opens on Monday. ${task.id}`,
    attachmentIds: [],
    profileId: setup.instance.profileId,
    authUserId: setup.user.id,
  });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.decisionUpdatePosted.name),
        sql`${eventOutbox.payload}->>'postId' = ${post.id}`,
      ),
    );
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the update');
  }
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, outboxRow.id));
    await db.delete(eventOutbox).where(eq(eventOutbox.id, outboxRow.id));
  });

  return {
    event: {
      id: outboxRow.id,
      name: Events.decisionUpdatePosted.name,
      data: Events.decisionUpdatePosted.schema.parse(outboxRow.payload),
    },
    postId: post.id,
    author: setup.user,
    member,
  };
};
