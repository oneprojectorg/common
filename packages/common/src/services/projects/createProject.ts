import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';

import { invalidateProfileUserAccessCache } from '../access';
import { insertProject } from './insertProject';
import type { Project } from './projectRead';
import type { CreateProjectInput } from './schemas';

/**
 * Creates a project from scratch: no proposal and no process. The creator
 * becomes the owner and an Admin of the project's profile. The procedure tier
 * is the gate: every caller it admits may create a project.
 */
export const createProject = async ({
  data,
  user,
}: {
  data: CreateProjectInput;
  user: User;
}): Promise<Project> => {
  const project = await db.transaction((tx) =>
    insertProject({
      tx,
      user,
      name: data.name,
      description: data.description,
      website: data.website,
      location: data.location,
    }),
  );

  // The creator's cached access entry predates this membership.
  await invalidateProfileUserAccessCache({
    authUserId: user.id,
    profileId: project.profileId,
  });

  return project;
};
