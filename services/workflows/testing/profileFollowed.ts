import { addProfileRelationship } from '@op/common';
import { db } from '@op/db/client';
import { activities, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { eq, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

// Through the follow service, so the event comes from a real outbox row.
export const followProfile = async ({
  authUserId,
  followedProfileId,
  onTestFinished,
}: {
  authUserId: string;
  followedProfileId: string;
  onTestFinished: OnTestFinished;
}) => {
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.targetId, followedProfileId));
  });
  await addProfileRelationship({
    targetProfileId: followedProfileId,
    relationshipType: 'following',
    authUserId,
  });
  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      sql`${eventOutbox.eventName} = ${Events.profileFollowed.name} and ${eventOutbox.payload}->>'followedProfileId' = ${followedProfileId}`,
    )
    .orderBy(sql`${eventOutbox.createdAt} desc`)
    .limit(1);
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the follow');
  }
  return {
    id: outboxRow.id,
    name: Events.profileFollowed.name,
    data: Events.profileFollowed.schema.parse(outboxRow.payload),
  };
};
