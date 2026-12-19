import { db } from '@op/db/client';
import {
  type AccessZonePermissionInput,
  type RoleOrGrant,
  checkPermission,
  permission,
} from 'access-zones';

import { NotFoundError, UnauthorizedError } from '../../utils';
import {
  type AccessUser,
  getOrgAccessUser,
  getProfileAccessRoles,
} from '../access';

type ProjectIds = { id: string; profileId: string };

type StewardOrganization = { id: string; profileId: string };

/**
 * The caller's effective roles on a stewarded profile: their direct roles and
 * permissions on it, plus their roles in every organization with an accepted
 * steward link (ADR 0027). Empty when the caller has no grant.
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
}): Promise<ProjectIds> => {
  const { project, roles } = await getProjectAccess({ user, projectId });

  if (!checkPermission(permissions, roles)) {
    throw new UnauthorizedError('Not authorized');
  }

  return project;
};

/**
 * The project's ids and the caller's effective roles on it. Throws when the
 * project does not exist.
 */
export const getProjectAccess = async ({
  user,
  projectId,
}: {
  user: AccessUser;
  projectId: string;
}): Promise<{ project: ProjectIds; roles: RoleOrGrant[] }> => {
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

  return { project, roles };
};

/**
 * The bits a person needs in an organization to make it a steward, or to
 * accept, decline or leave a stewardship for it. Creating a project needs
 * the same bits.
 */
export const STEWARDSHIP_PERMISSIONS = {
  profile: permission.CREATE,
} satisfies AccessZonePermissionInput;

/** Whether the caller may accept, decline or leave a stewardship for the organization. */
export const canActForStewardOrganization = async ({
  user,
  organizationId,
}: {
  user: AccessUser;
  organizationId: string;
}): Promise<boolean> => {
  const organizationUser = await getOrgAccessUser({ user, organizationId });

  return (
    organizationUser !== undefined &&
    checkPermission(STEWARDSHIP_PERMISSIONS, organizationUser.roles)
  );
};

/** The profile ids of the organizations the caller may act for as a steward. */
export const getActingForStewardProfileIds = async ({
  user,
  organizations,
}: {
  user: AccessUser;
  organizations: StewardOrganization[];
}): Promise<Set<string>> => {
  const permitted = await Promise.all(
    organizations.map(async ({ id, profileId }) =>
      (await canActForStewardOrganization({ user, organizationId: id }))
        ? [profileId]
        : [],
    ),
  );

  return new Set(permitted.flat());
};

/**
 * Asserts that each id is the profile of an organization, read in one query,
 * and returns the organizations.
 */
export const assertStewardOrganizations = async ({
  stewardProfileIds,
}: {
  stewardProfileIds: string[];
}): Promise<StewardOrganization[]> => {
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

  return organizations;
};

const getStewardOrganizationIds = async ({
  profileId,
}: {
  profileId: string;
}): Promise<string[]> => {
  const stewards = await db.query.profileStewards.findMany({
    where: { profileId, acceptedAt: { isNotNull: true } },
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
