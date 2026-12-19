import { db } from '@op/db/client';
import { checkPermission, permission } from 'access-zones';

import { NotFoundError } from '../../utils';
import type { AccessUser } from '../access';
import { getProjectAccessRoles } from './projectAuth';
import { type Project, getProjectRow } from './projectRead';
import { getLatestProjectStatuses } from './projectStatus';
import type { ProjectStatus } from './schemas';

/** What the caller may do on the project. For the UI only, not a gate. */
type ProjectAccess = {
  update: boolean;
  delete: boolean;
  admin: boolean;
};

/**
 * Reads a project by its profile's slug. Every caller that the procedure tier
 * admits may read it; `access` tells the UI which actions to offer.
 */
export const getProject = async ({
  slug,
  user,
}: {
  slug: string;
  user: AccessUser;
}): Promise<
  Project & { access: ProjectAccess; previousStatus: ProjectStatus | null }
> => {
  const project = await getProjectRow({ db, where: { profile: { slug } } });

  if (!project) {
    throw new NotFoundError('Project', slug);
  }

  const [roles, { previous }] = await Promise.all([
    getProjectAccessRoles({ user, profileId: project.profileId }),
    getLatestProjectStatuses({ profileId: project.profileId }),
  ]);

  return {
    ...project,
    previousStatus: previous,
    access: {
      update: checkPermission({ profile: permission.UPDATE }, roles),
      delete: checkPermission({ profile: permission.DELETE }, roles),
      admin: checkPermission({ profile: permission.ADMIN }, roles),
    },
  };
};
