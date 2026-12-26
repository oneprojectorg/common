import { and, db, eq, isNull } from '@op/db/client';
import { locations, posts, postsToProfiles, profiles } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { ConflictError, NotFoundError } from '../../utils';
import { invalidateProfileUserAccessCache } from '../access';
import { invalidateProfileCaches } from '../profile/invalidateProfileCaches';
import { assertProjectAccess } from './projectAuth';
import { projectFallbackPlaceId } from './utils';

/**
 * Deletes a project for good. A project with updates keeps its record, so the
 * delete refuses it: such a project is archived instead. Deleting its profile
 * cascades to the project row, the memberships, the steward links and the
 * location link. The cover object in storage stays, as it does when other
 * profiles are deleted.
 */
export const deleteProject = async ({
  projectId,
  user,
}: {
  projectId: string;
  user: User;
}): Promise<{ id: string; profileId: string }> => {
  const project = await assertProjectAccess({
    user,
    projectId,
    permissions: { profile: permission.DELETE },
  });
  const { profileId } = project;

  const memberAuthUserIds = await db.transaction(async (tx) => {
    const [update] = await tx
      .select({ postId: postsToProfiles.postId })
      .from(postsToProfiles)
      .innerJoin(
        posts,
        and(eq(posts.id, postsToProfiles.postId), isNull(posts.parentPostId)),
      )
      .where(eq(postsToProfiles.profileId, profileId))
      .limit(1);

    if (update) {
      throw new ConflictError('The project has updates');
    }

    // Read before the delete: the cascade removes the memberships.
    const members = await tx.query.profileUsers.findMany({
      where: { profileId },
      columns: { authUserId: true },
    });

    const deletedProfiles = await tx
      .delete(profiles)
      .where(eq(profiles.id, profileId))
      .returning({ id: profiles.id });

    if (!deletedProfiles.some(({ id }) => id === profileId)) {
      throw new NotFoundError('Project', projectId);
    }

    // Only the project's own row; a geocoded place row is shared.
    await tx
      .delete(locations)
      .where(eq(locations.placeId, projectFallbackPlaceId(profileId)));

    return members.map((member) => member.authUserId);
  });

  await Promise.all([
    invalidateProfileCaches({ profileId }),
    ...memberAuthUserIds.map((authUserId) =>
      invalidateProfileUserAccessCache({ authUserId, profileId }),
    ),
  ]);

  return { id: project.id, profileId: project.profileId };
};
