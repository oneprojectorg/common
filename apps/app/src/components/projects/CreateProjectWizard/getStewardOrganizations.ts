import { getPublicUrl } from '@/utils';
import type { CommonUser } from '@op/api/encoders';

import type { ProjectSteward } from './ProjectStewardsField';

/**
 * The organizations whose roles let the user create a profile, so a project.
 * The server checks the same bits again; this list only shapes the form.
 */
export function getStewardOrganizations(user: CommonUser): ProjectSteward[] {
  return getOrganizationsWhere({
    user,
    isIncluded: (organizationUser) =>
      Boolean(organizationUser.permissions?.profile?.create),
  });
}

/**
 * Every organization the user belongs to. An organization in which they may
 * not create a profile must accept before it stewards a project.
 */
export function getOrganizationsOfUser(user: CommonUser): ProjectSteward[] {
  return getOrganizationsWhere({ user, isIncluded: () => true });
}

/**
 * The organization a new project starts with: the current profile when the
 * person may create in it, else the first one. Undefined when there is none.
 */
export function getDefaultStewardOrganization({
  stewards,
  currentProfileId,
}: {
  stewards: ProjectSteward[];
  currentProfileId?: string | null;
}): ProjectSteward | undefined {
  return (
    stewards.find((steward) => steward.id === currentProfileId) ?? stewards[0]
  );
}

type OrganizationUser = NonNullable<CommonUser['organizationUsers']>[number];

function getOrganizationsWhere({
  user,
  isIncluded,
}: {
  user: CommonUser;
  isIncluded: (organizationUser: OrganizationUser) => boolean;
}): ProjectSteward[] {
  return (user.organizationUsers ?? []).flatMap((organizationUser) => {
    const profile = organizationUser.organization?.profile;

    if (!profile || !isIncluded(organizationUser)) {
      return [];
    }

    return [
      {
        id: profile.id,
        name: profile.name,
        avatarUrl: getPublicUrl(profile.avatarImage?.name),
      },
    ];
  });
}
