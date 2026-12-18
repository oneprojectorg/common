import { db } from '@op/db/client';
import { EntityType } from '@op/db/schema';
import { LIKE_REACTION_TYPE } from '@op/types';

import { assertProfileTypeAccess, getCurrentProfileId } from '../access';
import { decisionPermission } from '../decision/permissions';
import { assertCanReadProjectPosts } from '../posts/access';
import { loadPostContext, type PostContext } from '../posts/postContext';
import { addReaction } from './addReaction';
import { removeLike } from './removeLike';

export interface ToggleLikeOptions {
  user: { id: string };
  postId: string;
}

export type ToggleLikeResult = {
  action: 'added' | 'removed';
  context: PostContext;
};

/**
 * Toggles the current user's like on a post or comment.
 *
 * A caller can still be holding a pre-like reaction row. If it is one of the
 * types that counts as a like, the toggle removes it; if it is one of the types
 * that does not (a thumbs-down), the caller has not liked yet, so this replaces
 * that row with a like.
 */
export const toggleLike = async ({
  user,
  postId,
}: ToggleLikeOptions): Promise<ToggleLikeResult> => {
  const context = await loadPostContext(postId);

  // Prefer the pinned rootProfileId gate; fall back to associations for
  // legacy posts that predate the rootProfileId column.
  const profileIdsToAuthorize = context.rootProfileId
    ? [context.rootProfileId]
    : context.associatedProfileIds;

  await assertProfileTypeAccess({
    user,
    profileIds: profileIdsToAuthorize,
    policies: {
      [EntityType.DECISION]: {
        decisions: decisionPermission.SUBMIT_PROPOSALS,
      },
    },
  });

  // `assertProfileTypeAccess` passes a project. Whoever may reply to a project
  // post may like it: the walled garden.
  const projectProfile =
    profileIdsToAuthorize.length > 0
      ? await db.query.profiles.findFirst({
          where: {
            id: { in: profileIdsToAuthorize },
            type: EntityType.PROJECT,
          },
          columns: { id: true },
        })
      : undefined;
  if (projectProfile) {
    await assertCanReadProjectPosts({ user });
  }

  const profileId = await getCurrentProfileId(user.id);

  // Delete-then-decide rather than read-then-write: the delete is one statement
  // scoped to the like types, so a double-click can't have both requests see a
  // row and both remove it. A caller holding only a legacy thumbs-down deletes
  // nothing and falls through to liking, which replaces that row.
  const { removed } = await removeLike({ postId, profileId });

  if (removed) {
    return { action: 'removed', context };
  }

  await addReaction({
    postId,
    profileId,
    reactionType: LIKE_REACTION_TYPE,
  });

  return { action: 'added', context };
};
