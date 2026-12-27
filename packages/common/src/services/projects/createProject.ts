import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';

import { getCurrentProfileId } from '../access';
import { assertOrgAccess } from '../assert';
import { insertProject } from './insertProject';
import {
  STEWARDSHIP_PERMISSIONS,
  assertStewardOrganizations,
} from './projectAuth';
import type { Project } from './projectRead';
import type { CreateProjectInput } from './schemas';

/**
 * Creates a project from scratch: no proposal and no process. The
 * organizations whose profiles are `stewardProfileIds` steward it, and the
 * caller needs `profile: CREATE` in each of them.
 */
export const createProject = async ({
  data,
  user,
}: {
  data: CreateProjectInput;
  user: User;
}): Promise<Project> => {
  const stewardProfileIds = [...new Set(data.stewardProfileIds)];

  const organizations = await assertStewardOrganizations({ stewardProfileIds });

  await Promise.all(
    organizations.map((organization) =>
      assertOrgAccess({
        user,
        organizationId: organization.id,
        permissions: STEWARDSHIP_PERMISSIONS,
      }),
    ),
  );

  const createdByProfileId = await getCurrentProfileId(user.id);

  return db.transaction((tx) =>
    insertProject({
      tx,
      stewardProfileIds,
      name: data.name,
      description: data.description,
      website: data.website,
      location: data.location,
      createdByProfileId,
      updateCadence: data.updateCadence,
    }),
  );
};
