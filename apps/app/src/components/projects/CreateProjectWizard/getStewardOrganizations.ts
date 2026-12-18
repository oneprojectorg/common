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
