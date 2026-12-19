import { db } from '@op/db/client';
import { profileStatusUpdates } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { CommonError, ValidationError } from '../../utils';
import { getCurrentProfileId } from '../access';
import { lockProject } from './lockProject';
import { assertProjectAccess } from './projectAuth';
import { getLatestProjectStatuses } from './projectStatus';
import {
  type ProjectStatus,
  type SetProjectStatusInput,
  isProjectStatus,
} from './schemas';

type ProjectStatusChange = {
  id: string;
  profileId: string;
  status: ProjectStatus;
  statusUpdatedAt: string | null;
  previousStatus: ProjectStatus;
  /** False when the project already had the status, so nothing was written. */
  isChanged: boolean;
};

/**
 * Sets a project's status by adding a row to `profile_status_updates`. When
 * the project already has the status, it writes nothing.
 */
export const setProjectStatus = async ({
  user,
  projectId,
  status,
  postId,
}: SetProjectStatusInput & { user: User }): Promise<ProjectStatusChange> => {
  const { profileId } = await assertProjectAccess({
    user,
    projectId,
    permissions: { profile: permission.UPDATE },
  });

  if (!isProjectStatus(status)) {
    throw new ValidationError(`Unknown project status: ${status}`, {
      status: 'Must be a project status',
    });
  }

  if (postId) {
    await assertProjectUpdatePost({ postId, profileId });
  }

  const createdByProfileId = await getCurrentProfileId(user.id);

  return db.transaction(async (tx) => {
    // Two changes at once read the current status one after the other.
    await lockProject({ tx, projectId });

    const { current, currentSetAt } = await getLatestProjectStatuses({
      db: tx,
      profileId,
    });

    if (current === status) {
      return {
        id: projectId,
        profileId,
        status,
        statusUpdatedAt: currentSetAt,
        previousStatus: current,
        isChanged: false,
      };
    }

    const [row] = await tx
      .insert(profileStatusUpdates)
      .values({ profileId, status, postId, createdByProfileId })
      .returning({ createdAt: profileStatusUpdates.createdAt });

    if (!row) {
      throw new CommonError('Failed to set the project status');
    }

    return {
      id: projectId,
      profileId,
      status,
      statusUpdatedAt: row.createdAt,
      previousStatus: current,
      isChanged: true,
    };
  });
};

/** Asserts that the post is a top-level update on the project's profile. */
const assertProjectUpdatePost = async ({
  postId,
  profileId,
}: {
  postId: string;
  profileId: string;
}): Promise<void> => {
  const post = await db.query.posts.findFirst({
    where: { id: postId },
    columns: { parentPostId: true, rootProfileId: true },
  });

  if (!post || post.parentPostId !== null || post.rootProfileId !== profileId) {
    throw new ValidationError('The post is not an update on this project', {
      postId: 'Must be an update on this project',
    });
  }
};
