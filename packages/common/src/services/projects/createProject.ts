import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { assertOrgAccess, assertOrganizationByProfileId } from '../assert';
import { insertProject } from './insertProject';
import type { Project } from './projectRead';
import type { CreateProjectInput } from './schemas';

/**
 * Creates a project from scratch: no proposal and no process. The organization
 * whose profile is `stewardProfileId` stewards it, and the caller needs
 * `profile: CREATE` in that organization.
 */
export const createProject = async ({
  data,
  user,
}: {
  data: CreateProjectInput;
  user: User;
}): Promise<Project> => {
  const organization = await assertOrganizationByProfileId(
    data.stewardProfileId,
  );

  await assertOrgAccess({
    user,
    organizationId: organization.id,
    permissions: { profile: permission.CREATE },
  });

  return db.transaction((tx) =>
    insertProject({
      tx,
      stewardProfileIds: [data.stewardProfileId],
      name: data.name,
      description: data.description,
      website: data.website,
      location: data.location,
    }),
  );
};
