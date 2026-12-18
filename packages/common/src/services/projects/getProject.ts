import { db } from '@op/db/client';
import { checkPermission, permission } from 'access-zones';

import { NotFoundError } from '../../utils';
import { type AccessUser, getProfileAccessRoles } from '../access';
import { type Project, getProjectRow } from './projectRead';

/** What the caller may do on the project. For the UI only, not a gate. */
export type ProjectAccess = {
  admin: boolean;
  update: boolean;
  delete: boolean;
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
}): Promise<Project & { access: ProjectAccess }> => {
  const project = await getProjectRow({ db, where: { profile: { slug } } });

  if (!project) {
    throw new NotFoundError('Project', slug);
  }

  const roles = await getProfileAccessRoles({
    user,
    profileId: project.profileId,
  });

  return {
    ...project,
    access: {
      admin: checkPermission({ profile: permission.ADMIN }, roles),
      update: checkPermission({ profile: permission.UPDATE }, roles),
      delete: checkPermission({ profile: permission.DELETE }, roles),
    },
  };
};
