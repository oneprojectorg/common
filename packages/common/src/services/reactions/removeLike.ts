import { and, db, eq, inArray } from '@op/db/client';
import { postReactions } from '@op/db/schema';
import { LIKE_REACTION_TYPES } from '@op/types';

export interface RemoveLikeOptions {
  postId: string;
  profileId: string;
}

/**
 * Deletes the profile's like on a post and returns the ids it deleted.
 *
 * Scoped to the types that count as a like so a legacy thumbs-down is left
 * alone — the caller reads that as "not liked yet". The delete is a single
 * statement, so two concurrent toggles can't both see the row and both remove
 * it: exactly one gets a non-empty result.
 */
export const removeLike = async ({
  postId,
  profileId,
}: RemoveLikeOptions): Promise<{ removedIds: string[] }> => {
  const deleted = await db
    .delete(postReactions)
    .where(
      and(
        eq(postReactions.postId, postId),
        eq(postReactions.profileId, profileId),
        inArray(postReactions.reactionType, LIKE_REACTION_TYPES),
      ),
    )
    .returning({ id: postReactions.id });

  return { removedIds: deleted.map(({ id }) => id) };
};
