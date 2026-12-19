import { getPublicUrl } from '@/utils';
import type { CommonUser } from '@op/api/encoders';

import type { ProjectSteward } from './ProjectStewardsField';

/**
 * The organizations whose roles let the user create a profile, so a project.
 * The server checks the same bits again; this list only shapes the form.
 */
export function getStewardOrganizations(user: CommonUser): ProjectSteward[] {
  return (user.organizationUsers ?? []).flatMap((organizationUser) => {
    const profile = organizationUser.organization?.profile;

    if (!profile || !organizationUser.permissions?.profile?.create) {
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
