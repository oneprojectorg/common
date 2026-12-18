import { db, eq } from '@op/db/client';
import { profiles } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { NotFoundError } from '../../utils';
import { invalidateProfileUserAccessCache } from '../access';
import { invalidateProfileCaches } from '../profile/invalidateProfileCaches';
import { assertProjectAccess } from './projectAuth';

/**
 * Deletes a project for good. Deleting its profile cascades to the project
 * row, the memberships, the location link and the posts.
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

  const deletedProfiles = await db
    .delete(profiles)
    .where(eq(profiles.id, project.profileId))
    .returning({ id: profiles.id });

  if (!deletedProfiles.some(({ id }) => id === project.profileId)) {
    throw new NotFoundError('Project', projectId);
  }

  await Promise.all([
    invalidateProfileCaches({ profileId: project.profileId }),
    invalidateProfileUserAccessCache({
      authUserId: user.id,
      profileId: project.profileId,
    }),
  ]);

  return project;
};
