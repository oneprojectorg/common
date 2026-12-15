import type { User } from '@op/supabase/lib';
import { checkPermission, permission } from 'access-zones';

import { UnauthorizedError } from '../../utils';
import { getProfileAccessRolesWithOrgFallback } from '../access';

/**
 * Asserts the caller may name `stewardProfileId` as a process's steward: profile
 * ADMIN on it, with the org fallback org grants need. The owner profile is exempt.
 */
export const assertCanStewardToProfile = async ({
  user,
  stewardProfileId,
  ownerProfileId,
}: {
  user: User;
  stewardProfileId: string;
  ownerProfileId: string | null;
}) => {
  if (stewardProfileId === ownerProfileId) {
    return;
  }

  const stewardRoles = await getProfileAccessRolesWithOrgFallback({
    user,
    profileId: stewardProfileId,
  });

  if (!checkPermission({ profile: permission.ADMIN }, stewardRoles)) {
    throw new UnauthorizedError(
      'Not authorized to steward a process to this profile',
    );
  }
};
