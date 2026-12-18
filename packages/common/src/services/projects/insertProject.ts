import type { TransactionType } from '@op/db/client';
import {
  EntityType,
  profileUserToAccessRoles,
  profileUsers,
  profiles,
  projects,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { CommonError } from '../../utils';
import { assertGlobalRole } from '../assert';
import type { LocationData } from '../decision/proposalDataSchema';
import { syncProfileLocation } from '../profile/syncProfileLocation';
import { generateUniqueProfileSlug } from '../profile/utils';
import { type Project, getProjectRow } from './projectRead';
import { projectFallbackPlaceId } from './utils';

/**
 * Writes a new project with its profile, the creator's owner membership with
 * the global Admin role, and its location, inside the caller's transaction.
 * The caller asserts access and drops the creator's access cache after the
 * commit. Without `processInstanceId` the project starts from scratch.
 */
export const insertProject = async ({
  tx,
  user,
  name,
  description,
  website,
  location,
  processInstanceId,
}: {
  tx: TransactionType;
  user: User;
  name: string;
  description?: string;
  website?: string;
  location?: LocationData | null;
  processInstanceId?: string;
}): Promise<Project> => {
  const adminRole = await assertGlobalRole('Admin', tx);
  const slug = await generateUniqueProfileSlug({ name, db: tx });

  const [profile] = await tx
    .insert(profiles)
    .values({
      type: EntityType.PROJECT,
      name,
      slug,
      bio: description,
      website,
    })
    .returning({ id: profiles.id });

  if (!profile) {
    throw new CommonError('Failed to create project profile');
  }

  const [profileUser] = await tx
    .insert(profileUsers)
    .values({
      profileId: profile.id,
      authUserId: user.id,
      email: user.email,
      isOwner: true,
    })
    .returning({ id: profileUsers.id });

  if (!profileUser) {
    throw new CommonError('Failed to create project profile user');
  }

  await tx.insert(profileUserToAccessRoles).values({
    profileUserId: profileUser.id,
    accessRoleId: adminRole.id,
  });

  const [project] = await tx
    .insert(projects)
    .values({ profileId: profile.id, processInstanceId })
    .returning({ id: projects.id });

  if (!project) {
    throw new CommonError('Failed to create project');
  }

  if (location) {
    await syncProfileLocation({
      tx,
      profileId: profile.id,
      location,
      fallbackPlaceId: projectFallbackPlaceId(profile.id),
    });
  }

  const created = await getProjectRow({ db: tx, where: { id: project.id } });

  if (!created) {
    throw new CommonError('Failed to create project');
  }

  return created;
};
