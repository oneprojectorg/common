import { and, db, eq } from '@op/db/client';
import { postReactions } from '@op/db/schema';
import { Events } from '@op/events';

import { writeOutboxEvent } from '../notifications/writeOutboxEvent';

export interface AddReactionOptions {
  postId: string;
  profileId: string;
  reactionType: string;
}

export const addReaction = async (options: AddReactionOptions) => {
  const { postId, profileId, reactionType } = options;

  await db.transaction(async (tx) => {
    // First, remove any existing reaction from this user on this post
    await tx
      .delete(postReactions)
      .where(
        and(
          eq(postReactions.postId, postId),
          eq(postReactions.profileId, profileId),
        ),
      );

    // Then add the new reaction. Two concurrent likes both delete nothing and
    // both insert the same (post, profile, 'like') key, so the loser of that
    // race would hit the unique index — it already has what it wanted.
    const [inserted] = await tx
      .insert(postReactions)
      .values({
        postId,
        profileId,
        reactionType,
      })
      .onConflictDoNothing()
      .returning({ id: postReactions.id });

    if (inserted) {
      await writeOutboxEvent({
        eventName: Events.postReactionAdded.name,
        payload: {
          sourceProfileId: profileId,
          postId,
          reactionId: inserted.id,
          reactionType,
        },
        db: tx,
      });
    }
  });
};
