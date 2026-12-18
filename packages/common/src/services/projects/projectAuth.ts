import { db } from '@op/db/client';
import type { AccessZonePermissionInput } from 'access-zones';

import { NotFoundError } from '../../utils';
import type { AccessUser } from '../access';
import { assertProfileAccess } from '../assert';

/**
 * Asserts the caller holds `permissions` on the project's profile and returns
 * the project's ids. No organization fallback: only members of the project's
 * profile pass.
 */
export const assertProjectAccess = async ({
  user,
  projectId,
  permissions,
}: {
  user: AccessUser;
  projectId: string;
  permissions: AccessZonePermissionInput;
}): Promise<{ id: string; profileId: string }> => {
  const project = await db.query.projects.findFirst({
    where: { id: projectId },
    columns: { id: true, profileId: true },
  });

  if (!project) {
    throw new NotFoundError('Project', projectId);
  }

  await assertProfileAccess({
    user,
    profileId: project.profileId,
    permissions,
  });

  return project;
};
