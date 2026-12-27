import { invalidate } from '@op/cache';
import { type TransactionType, db } from '@op/db/client';
import { EntityType, attachments, posts, postsToProfiles } from '@op/db/schema';
import { Events, event } from '@op/events';
import { logger } from '@op/logging';
import { CreatePostInput } from '@op/types';
import { waitUntil } from '@vercel/functions';
import { eq } from 'drizzle-orm';

import { CommonError, ValidationError } from '../../utils';
import { getCurrentProfileId } from '../access';
import { writeOutboxEvent } from '../notifications';
import {
  resolveProjectStewardAuthor,
  resolveProjectUpdateAuthor,
} from '../projects/projectAuth';
import { advanceProjectUpdateDue } from '../projects/projectUpdateDue';
import { assertPostWriteAccess } from './access';
import { resolvePostRoots } from './resolvePostRoots';

interface CreatePostServiceInput extends CreatePostInput {
  authUserId: string;
}

export const createPost = async (input: CreatePostServiceInput) => {
  const {
    content,
    attachmentIds = [],
    parentPostId,
    profileId: targetProfileId,
    proposalId,
    authorProfileId: requestedAuthorProfileId,
    authUserId,
  } = input;

  // getCurrentProfileId and resolvePostRoots are independent reads — run them
  // together. resolvePostRoots pins the access gate (rootProfileId) and thread
  // root (rootPostId) at write time, handling the proposal → parent-decision
  // lookup so rootProfileId is always the correct gate even when the target is
  // a proposal profile (which carries no permissions of its own).
  const [
    profileId,
    {
      rootProfileId,
      rootPostId,
      targetProfileType,
      rootProfileType,
      resolvedInstance,
    },
  ] = await Promise.all([
    getCurrentProfileId(authUserId),
    resolvePostRoots({
      targetProfileId,
      parentPostId,
    }),
  ]);

  // Access gate: must pass before any row is written. Dispatches by the
  // root profile type — DECISION via the existing announcement/comment
  // split, ORG comments and PROJECT posts via walled-garden membership,
  // INDIVIDUAL/USER deny-by-default (no individual-post surface yet).
  await assertPostWriteAccess({
    user: { id: authUserId },
    rootProfileId,
    rootPostId,
    targetProfileId,
    proposalId,
    resolvedInstance,
  });

  // postsToProfiles inheritance for comments is purely a feed/discovery
  // index now — auth is pinned on rootProfileId above. We still pre-read
  // parent associations to inherit them onto the comment.
  const parentProfiles =
    !targetProfileId && parentPostId
      ? await db
          .select({ profileId: postsToProfiles.profileId })
          .from(postsToProfiles)
          .where(eq(postsToProfiles.postId, parentPostId))
      : [];

  let postKind:
    | 'comment'
    | 'proposalComment'
    | 'projectUpdate'
    | 'decisionUpdate'
    | undefined;
  if (parentPostId) {
    postKind = 'comment';
  } else if (proposalId && targetProfileId) {
    postKind = 'proposalComment';
  } else if (targetProfileId && targetProfileType === EntityType.PROJECT) {
    postKind = 'projectUpdate';
  } else if (targetProfileId) {
    postKind = 'decisionUpdate';
  }

  const isProjectReply =
    postKind === 'comment' && rootProfileType === EntityType.PROJECT;

  if (
    requestedAuthorProfileId &&
    postKind !== 'projectUpdate' &&
    !isProjectReply
  ) {
    throw new ValidationError('Only a post on a project takes an author', {
      authorProfileId: 'Allowed only on an update or a reply on a project',
    });
  }

  // A project update speaks for a steward organization, and so does a reply
  // by a person who may post updates (D25); any other post for the person's
  // current profile.
  let authorProfileId = profileId;
  if (postKind === 'projectUpdate' && targetProfileId) {
    authorProfileId = await resolveProjectUpdateAuthor({
      user: { id: authUserId },
      projectProfileId: targetProfileId,
      authorProfileId: requestedAuthorProfileId,
    });
  } else if (isProjectReply && rootProfileId) {
    authorProfileId =
      (await resolveProjectStewardAuthor({
        user: { id: authUserId },
        projectProfileId: rootProfileId,
        authorProfileId: requestedAuthorProfileId,
      })) ?? profileId;
  }

  const newPost = await db.transaction(async (tx) => {
    if (parentPostId) {
      await assertParentPostExists(tx, parentPostId);
    }

    const [newPost] = await tx
      .insert(posts)
      .values({
        content,
        parentPostId: parentPostId || null,
        profileId: authorProfileId,
        rootProfileId,
        rootPostId,
      })
      .returning();

    if (!newPost) {
      throw new CommonError('Failed to create post');
    }

    await linkPostToProfiles(tx, {
      postId: newPost.id,
      targetProfileId,
      parentPostId,
      parentProfiles,
    });
    await insertPostAttachments(tx, {
      postId: newPost.id,
      profileId,
      attachmentIds,
    });

    if (postKind === 'comment' && parentPostId) {
      await writeOutboxEvent({
        eventName: Events.commentPosted.name,
        payload: {
          postId: newPost.id,
          parentPostId,
          authorProfileId,
          posterAuthUserId: authUserId,
        },
        db: tx,
      });
    }

    if (postKind === 'proposalComment') {
      await writeOutboxEvent({
        eventName: Events.proposalCommentPosted.name,
        payload: {
          postId: newPost.id,
          proposalId: proposalId!,
          authorProfileId: profileId,
        },
        db: tx,
      });
    }

    if (postKind === 'projectUpdate' && targetProfileId) {
      await advanceProjectUpdateDue({
        tx,
        projectProfileId: targetProfileId,
      });
      await writeOutboxEvent({
        eventName: Events.projectUpdatePosted.name,
        payload: {
          postId: newPost.id,
          projectProfileId: targetProfileId,
          authorProfileId,
          posterAuthUserId: authUserId,
        },
        db: tx,
      });
    }

    return newPost;
  });

  waitUntil(
    (async () => {
      // Async moderation pass. Covers posts and comments alike. Isolated from
      // the notification sends below so a failure on one side never suppresses
      // the other.
      try {
        await event.send({
          name: Events.contentSubmitted.name,
          data: {
            itemType: 'post',
            itemId: newPost.id,
          },
        });
      } catch (error) {
        logger.error('Failed to submit post for moderation review', { error });
      }

      try {
        switch (postKind) {
          case 'decisionUpdate':
            await event.send({
              name: Events.decisionUpdatePosted.name,
              data: {
                postId: newPost.id,
                targetProfileId: targetProfileId!,
                authorProfileId: profileId,
              },
            });
            break;
        }
      } catch (error) {
        logger.error('Failed to enqueue notification event', { error });
      }
    })(),
  );

  if (targetProfileId) {
    await invalidate({
      type: 'profile',
      params: [targetProfileId],
    });
  }

  return {
    ...newPost,
    likeCount: 0,
    userHasLiked: false,
    likeUsers: [],
    commentCount: 0,
  };
};

const assertParentPostExists = async (
  tx: TransactionType,
  parentPostId: string,
) => {
  const parentPost = await tx
    .select({ id: posts.id })
    .from(posts)
    .where(eq(posts.id, parentPostId))
    .limit(1);

  if (parentPost.length === 0) {
    throw new CommonError('Parent post not found');
  }
};

const linkPostToProfiles = async (
  tx: TransactionType,
  {
    postId,
    targetProfileId,
    parentPostId,
    parentProfiles,
  }: {
    postId: string;
    targetProfileId?: string;
    parentPostId?: string;
    parentProfiles: Array<{ profileId: string }>;
  },
) => {
  if (targetProfileId) {
    await tx.insert(postsToProfiles).values({
      postId,
      profileId: targetProfileId,
    });
    return;
  }

  if (!parentPostId) {
    throw new CommonError('Failed to create post');
  }

  // Auth is pinned on rootProfileId above, so postsToProfiles is now a
  // pure feed/discovery index. Inherit every parent association.
  if (parentProfiles.length > 0) {
    await tx
      .insert(postsToProfiles)
      .values(parentProfiles.map(({ profileId }) => ({ postId, profileId })));
  }
};

const insertPostAttachments = async (
  tx: TransactionType,
  {
    postId,
    profileId,
    attachmentIds,
  }: { postId: string; profileId: string; attachmentIds: string[] },
) => {
  if (attachmentIds.length === 0) {
    return;
  }

  const storageObjects = await tx.query.objectsInStorage.findMany({
    where: { id: { in: attachmentIds } },
  });

  if (storageObjects.length === 0) {
    return;
  }

  await tx.insert(attachments).values(
    storageObjects.map((storageObject) => ({
      postId,
      storageObjectId: storageObject.id,
      profileId,
      fileName:
        storageObject?.name
          ?.split('/')
          .slice(-1)[0]
          ?.split('_')
          .slice(1)
          .join('_') ?? '',
      mimeType: (storageObject.metadata as { mimetype: string }).mimetype,
    })),
  );
};
