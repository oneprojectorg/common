import { createPost } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, eventOutbox, notifications } from '@op/db/schema';
import { Events } from '@op/events';
import { eq, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

export const seedCommentOnMemberProposal = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
  { authorComments = false }: { authorComments?: boolean } = {},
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
    proposalData: { title: `Preference target ${task.id}` },
  });

  const postComment = async (content: string) => {
    const post = await createPost({
      content,
      attachmentIds: [],
      profileId: proposal.profileId,
      proposalId: proposal.id,
      authUserId: authorComments ? author.authUserId : setup.user.id,
    });
    const [outboxRow] = await db
      .select()
      .from(eventOutbox)
      .where(sql`${eventOutbox.payload}->>'postId' = ${post.id}`);
    if (!outboxRow) {
      throw new Error('Seed failed: no outbox row for the comment');
    }

    onTestFinished(async () => {
      await db
        .delete(activities)
        .where(eq(activities.idempotencyKey, outboxRow.id));
      await db.delete(eventOutbox).where(eq(eventOutbox.id, outboxRow.id));
    });

    const event = {
      id: outboxRow.id,
      name: Events.proposalCommentPosted.name,
      data: Events.proposalCommentPosted.schema.parse(outboxRow.payload),
    };

    return { event, postId: post.id };
  };

  const { event, postId } = await postComment('A comment from someone else');

  return { author, event, postId, postComment };
};

export const notificationsFor = async (
  authUserId: string,
  idempotencyKey: string,
) =>
  db
    .select({ id: notifications.id })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(
      sql`${notifications.authUserId} = ${authUserId} and ${activities.idempotencyKey} = ${idempotencyKey}`,
    );
