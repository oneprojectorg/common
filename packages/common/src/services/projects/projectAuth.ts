import { db } from '@op/db/client';
import {
  type AccessZonePermissionInput,
  type RoleOrGrant,
  checkPermission,
} from 'access-zones';

import { NotFoundError, UnauthorizedError } from '../../utils';
import {
  type AccessUser,
  getOrgAccessUser,
  getProfileAccessRoles,
} from '../access';

/**
 * The caller's effective roles on a stewarded profile: their direct roles and
 * permissions on it, plus their roles in every organization that stewards it
 * (ADR 0027). Empty when the caller has no grant.
 */
export const getProjectAccessRoles = async ({
  user,
  profileId,
}: {
  user?: AccessUser;
  profileId: string;
}): Promise<RoleOrGrant[]> => {
  const [profileRoles, stewardOrganizationIds] = await Promise.all([
    getProfileAccessRoles({ user, profileId }),
    // The public sentinel is never an organization member.
    user ? getStewardOrganizationIds({ profileId }) : [],
  ]);

  const stewardOrganizationUsers = await Promise.all(
    stewardOrganizationIds.map((organizationId) =>
      getOrgAccessUser({ user, organizationId }),
    ),
  );

  return [
    ...profileRoles,
    ...stewardOrganizationUsers.flatMap(
      (organizationUser) => organizationUser?.roles ?? [],
    ),
  ];
};

/**
 * Asserts the caller holds `permissions` on the project's profile, through a
 * direct membership or a steward organization, and returns the project's ids.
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

  const roles = await getProjectAccessRoles({
    user,
    profileId: project.profileId,
  });

  if (!checkPermission(permissions, roles)) {
    throw new UnauthorizedError('Not authorized');
  }

  return project;
};

const getStewardOrganizationIds = async ({
  profileId,
}: {
  profileId: string;
}): Promise<string[]> => {
  const stewards = await db.query.profileStewards.findMany({
    where: { profileId },
    columns: {},
    with: {
      stewardProfile: {
        columns: {},
        with: { organization: { columns: { id: true } } },
      },
    },
  });

  return stewards.flatMap(
    ({ stewardProfile }) => stewardProfile.organization?.id ?? [],
  );
};
