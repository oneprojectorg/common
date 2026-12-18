import { db, eq, sql } from '@op/db/client';
import { profiles, projects } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { CommonError } from '../../utils';
import { invalidateProfileCaches } from '../profile/invalidateProfileCaches';
import { syncProfileLocation } from '../profile/syncProfileLocation';
import { assertProjectAccess } from './projectAuth';
import { type Project, getProjectRow } from './projectRead';
import type { UpdateProjectInput } from './schemas';
import { projectFallbackPlaceId } from './utils';

/**
 * Updates a project's name, description, website and location. A rename
 * keeps the slug, so links to the project stay valid.
 */
export const updateProject = async ({
  data,
  user,
}: {
  data: UpdateProjectInput;
  user: User;
}): Promise<Project> => {
  const { projectId, name, description, website, location } = data;

  const { profileId } = await assertProjectAccess({
    user,
    projectId,
    permissions: { profile: permission.UPDATE },
  });

  const project = await db.transaction(async (tx) => {
    if (
      name !== undefined ||
      description !== undefined ||
      website !== undefined
    ) {
      await tx
        .update(profiles)
        .set({ name, bio: description, website })
        .where(eq(profiles.id, profileId));
    }

    if (location !== undefined) {
      await syncProfileLocation({
        tx,
        profileId,
        location: location ?? undefined,
        fallbackPlaceId: projectFallbackPlaceId(profileId),
      });
    }

    await tx
      .update(projects)
      .set({ updatedAt: sql`(now() AT TIME ZONE 'utc'::text)` })
      .where(eq(projects.id, projectId));

    return getProjectRow({ db: tx, where: { id: projectId } });
  });

  if (!project) {
    throw new CommonError('Failed to update project');
  }

  await invalidateProfileCaches({ profileId });

  return project;
};
