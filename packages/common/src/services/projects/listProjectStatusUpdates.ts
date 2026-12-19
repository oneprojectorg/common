import { and, db, desc, eq, inArray, isNull, lte, sql } from '@op/db/client';
import { posts, profileStatusUpdates } from '@op/db/schema';

import { NotFoundError } from '../../utils';
import type { AccessUser } from '../access';
import { assertPostReadAccess } from '../posts/access';
import { toProjectStatus } from './projectStatus';
import {
  DEFAULT_PROJECT_STATUS,
  type ListProjectStatusUpdatesInput,
  type ProjectStatus,
} from './schemas';

type ProjectUpdateStatus = {
  postId: string;
  /**
   * The status the update moved the project to. When the update changed no
   * status, the status the project had when it was posted.
   */
  status: ProjectStatus;
  isStatusChange: boolean;
};

/**
 * The status of each update in `postIds`, in one query. A post id that is
 * not a top-level update on the project is left out.
 */
export const listProjectStatusUpdates = async ({
  user,
  projectId,
  postIds,
}: ListProjectStatusUpdatesInput & { user: AccessUser }): Promise<{
  items: ProjectUpdateStatus[];
}> => {
  const project = await db.query.projects.findFirst({
    where: { id: projectId },
    columns: { profileId: true },
  });

  if (!project) {
    throw new NotFoundError('Project', projectId);
  }

  const { profileId } = project;
  await assertPostReadAccess({ user, profileId });

  if (postIds.length === 0) {
    return { items: [] };
  }

  const rows = await db
    .select({
      postId: posts.id,
      changedTo: sql<
        string | null
      >`(${latestStatus(and(eq(profileStatusUpdates.profileId, profileId), eq(profileStatusUpdates.postId, posts.id)))})`,
      statusWhenPosted: sql<string>`coalesce((${latestStatus(and(eq(profileStatusUpdates.profileId, profileId), lte(profileStatusUpdates.createdAt, posts.createdAt)))}), ${DEFAULT_PROJECT_STATUS})`,
    })
    .from(posts)
    .where(
      and(
        inArray(posts.id, postIds),
        isNull(posts.parentPostId),
        eq(posts.rootProfileId, profileId),
      ),
    );

  return {
    items: rows.map(({ postId, changedTo, statusWhenPosted }) => ({
      postId,
      status: toProjectStatus(changedTo ?? statusWhenPosted),
      isStatusChange: changedTo !== null,
    })),
  };
};

const latestStatus = (condition: ReturnType<typeof and>) =>
  db
    .select({ status: profileStatusUpdates.status })
    .from(profileStatusUpdates)
    .where(condition)
    .orderBy(
      desc(profileStatusUpdates.createdAt),
      desc(profileStatusUpdates.id),
    )
    .limit(1);
