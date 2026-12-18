import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { NotFoundError } from '../../utils';
import { assertOrgAccess } from '../assert';
import { insertProject } from './insertProject';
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

  const organizations = await db.query.organizations.findMany({
    where: { profileId: { in: stewardProfileIds } },
    columns: { id: true, profileId: true },
  });

  const organizationProfileIds = new Set(
    organizations.map(({ profileId }) => profileId),
  );
  const missingProfileId = stewardProfileIds.find(
    (profileId) => !organizationProfileIds.has(profileId),
  );

  if (missingProfileId) {
    throw new NotFoundError('Organization', missingProfileId);
  }

  await Promise.all(
    organizations.map((organization) =>
      assertOrgAccess({
        user,
        organizationId: organization.id,
        permissions: { profile: permission.CREATE },
      }),
    ),
  );

  return db.transaction((tx) =>
    insertProject({
      tx,
      stewardProfileIds,
      name: data.name,
      description: data.description,
      website: data.website,
      location: data.location,
    }),
  );
};
