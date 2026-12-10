import { toggleLike } from '@op/common';
import { db } from '@op/db/client';
import { activities, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

export const likePost = async ({
  postId,
  authUserId,
  onTestFinished,
}: {
  postId: string;
  authUserId: string;
  onTestFinished: OnTestFinished;
}) => {
  await toggleLike({ user: { id: authUserId }, postId });
  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.postReactionAdded.name),
        sql`${eventOutbox.payload}->>'postId' = ${postId}`,
      ),
    );
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the like');
  }

  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, outboxRow.id));
    await db.delete(eventOutbox).where(eq(eventOutbox.id, outboxRow.id));
  });

  return {
    id: outboxRow.id,
    name: Events.postReactionAdded.name,
    data: Events.postReactionAdded.schema.parse(outboxRow.payload),
  };
};
