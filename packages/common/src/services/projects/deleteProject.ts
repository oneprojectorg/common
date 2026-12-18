import { db, eq } from '@op/db/client';
import { locations, profiles } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { NotFoundError } from '../../utils';
import { invalidateProfileUserAccessCache } from '../access';
import { invalidateProfileCaches } from '../profile/invalidateProfileCaches';
import { assertProjectAccess } from './projectAuth';
import { projectFallbackPlaceId } from './utils';

/**
 * Deletes a project for good. Deleting its profile cascades to the project
 * row, the memberships, the steward links, the location link and the posts.
 * The cover object in storage stays, as it does when other profiles are
 * deleted.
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

  return project;
};
