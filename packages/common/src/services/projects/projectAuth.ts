import { db } from '@op/db/client';
import {
  type AccessZonePermissionInput,
  type RoleOrGrant,
  checkPermission,
  permission,
} from 'access-zones';

import { NotFoundError, UnauthorizedError, ValidationError } from '../../utils';
import {
  type AccessUser,
  getOrgAccessUser,
  getProfileAccessRoles,
} from '../access';
import { liveStewardLinkFilter } from './stewardLinks';

type ProjectIds = {
  id: string;
  profileId: string;
  processInstanceId: string | null;
};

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
  const [profileRoles, stewardOrganizations] = await Promise.all([
    getProfileAccessRoles({ user, profileId }),
    // The public sentinel is never an organization member.
    user ? getAcceptedStewardOrganizations({ profileId }) : [],
  ]);

  const stewardOrganizationUsers = await Promise.all(
    stewardOrganizations.map(({ id }) =>
      getOrgAccessUser({ user, organizationId: id }),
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
    columns: { id: true, profileId: true, processInstanceId: true },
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
 * Whether the caller may set the project's update cadence: they may update
 * the project, and, for a project made in a decision process, they administer
 * that process. The organization that ran the process holds its stewards to
 * the cadence; the other stewards see it but cannot change it.
 */
export const canSetProjectUpdateCadence = async ({
  user,
  project,
  roles,
}: {
  user: AccessUser;
  project: Pick<ProjectIds, 'processInstanceId'>;
  roles: RoleOrGrant[];
}): Promise<boolean> => {
  if (!checkPermission({ profile: permission.UPDATE }, roles)) {
    return false;
  }

  if (!project.processInstanceId) {
    return true;
  }

  const instance = await db.query.processInstances.findFirst({
    where: { id: project.processInstanceId },
    columns: { profileId: true },
  });

  if (!instance?.profileId) {
    return false;
  }

  const processRoles = await getProfileAccessRoles({
    user,
    profileId: instance.profileId,
  });

  return checkPermission({ decisions: permission.ADMIN }, processRoles);
};

/** Asserts {@link canSetProjectUpdateCadence} and returns the project's ids. */
export const assertCanSetProjectUpdateCadence = async ({
  user,
  projectId,
}: {
  user: AccessUser;
  projectId: string;
}): Promise<ProjectIds> => {
  const { project, roles } = await getProjectAccess({ user, projectId });

  if (!(await canSetProjectUpdateCadence({ user, project, roles }))) {
    throw new UnauthorizedError('Not authorized');
  }

  return project;
};

/**
 * The bits a person needs in an organization to make it a steward, or to
 * accept, decline or leave a stewardship for it. Creating a project needs
 * the same bits.
 */
export const STEWARDSHIP_PERMISSIONS = {
  profile: permission.CREATE,
} satisfies AccessZonePermissionInput;

/** The profile ids of the organizations the caller may act for as a steward. */
export const getActingForStewardProfileIds = ({
  user,
  organizations,
}: {
  user: AccessUser;
  organizations: StewardOrganization[];
}): Promise<Set<string>> =>
  getPermittedOrganizationProfileIds({
    user,
    organizations,
    permissions: STEWARDSHIP_PERMISSIONS,
  });

/** The bits a person needs in a steward organization to post a project update as it. */
const UPDATE_AUTHOR_PERMISSIONS = {
  profile: permission.UPDATE,
} satisfies AccessZonePermissionInput;

/**
 * The profile ids of the project's accepted steward organizations that the
 * caller may post an update as.
 */
export const getUpdateAuthorProfileIds = async ({
  user,
  profileId,
}: {
  user: AccessUser;
  profileId: string;
}): Promise<Set<string>> =>
  getPermittedOrganizationProfileIds({
    user,
    organizations: await getAcceptedStewardOrganizations({ profileId }),
    permissions: UPDATE_AUTHOR_PERMISSIONS,
  });

/**
 * The steward organization a project update is posted as: the one the caller
 * names, or else the only one they may post as. Throws when they may not post
 * as the one they name, or may post as several and name none.
 */
export const resolveProjectUpdateAuthor = async ({
  user,
  projectProfileId,
  authorProfileId,
}: {
  user: AccessUser;
  projectProfileId: string;
  authorProfileId?: string;
}): Promise<string> => {
  const authorProfileIds = await getUpdateAuthorProfileIds({
    user,
    profileId: projectProfileId,
  });

  return pickStewardAuthor({ authorProfileIds, authorProfileId });
};

/**
 * The steward organization a reply or a status change on a project speaks
 * for, by the rule for updates. Undefined when the caller may post as no
 * steward organization and names none: they act as themselves.
 */
export const resolveProjectStewardAuthor = async ({
  user,
  projectProfileId,
  authorProfileId,
}: {
  user: AccessUser;
  projectProfileId: string;
  authorProfileId?: string;
}): Promise<string | undefined> => {
  const authorProfileIds = await getUpdateAuthorProfileIds({
    user,
    profileId: projectProfileId,
  });

  if (!authorProfileId && authorProfileIds.size === 0) {
    return undefined;
  }

  return pickStewardAuthor({ authorProfileIds, authorProfileId });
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

const getPermittedOrganizationProfileIds = async ({
  user,
  organizations,
  permissions,
}: {
  user: AccessUser;
  organizations: StewardOrganization[];
  permissions: AccessZonePermissionInput;
}): Promise<Set<string>> => {
  const permitted = await Promise.all(
    organizations.map(async ({ id, profileId }) => {
      const organizationUser = await getOrgAccessUser({
        user,
        organizationId: id,
      });
      return organizationUser &&
        checkPermission(permissions, organizationUser.roles)
        ? [profileId]
        : [];
    }),
  );

  return new Set(permitted.flat());
};

const getAcceptedStewardOrganizations = async ({
  profileId,
}: {
  profileId: string;
}): Promise<StewardOrganization[]> => {
  const stewards = await db.query.profileStewards.findMany({
    where: {
      profileId,
      acceptedAt: { isNotNull: true },
      ...liveStewardLinkFilter,
    },
    columns: {},
    with: {
      stewardProfile: {
        columns: {},
        with: { organization: { columns: { id: true, profileId: true } } },
      },
    },
  });

  return stewards.flatMap(({ stewardProfile }) =>
    stewardProfile.organization ? [stewardProfile.organization] : [],
  );
};

const pickStewardAuthor = ({
  authorProfileIds,
  authorProfileId,
}: {
  authorProfileIds: Set<string>;
  authorProfileId?: string;
}): string => {
  if (authorProfileId) {
    if (!authorProfileIds.has(authorProfileId)) {
      throw new UnauthorizedError('You may not post as this organization');
    }
    return authorProfileId;
  }

  const [onlyAuthorProfileId, ...otherAuthorProfileIds] = authorProfileIds;
  if (!onlyAuthorProfileId) {
    throw new UnauthorizedError('You may not post an update on this project');
  }
  if (otherAuthorProfileIds.length > 0) {
    throw new ValidationError('Choose the organization to post as', {
      authorProfileId: 'Required when you may post as several organizations',
    });
  }
  return onlyAuthorProfileId;
};
