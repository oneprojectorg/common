import { db } from '@op/db/client';
import { EntityType } from '@op/db/schema';

import { NotFoundError } from '../../utils/error';
import { assertProfileAdmin } from '../assert';
import { emitDecisionMemberRolesChanged } from '../decision/events/emitDecisionMemberRolesChanged';
import { type AccessUser, invalidateProfileUserAccessCache } from './index';
import type { ProfileUserPermissions } from './schemas/profileUserPermissions';
import { setProfileUserPermissions } from './setProfileUserPermissions';

/**
 * Replaces the permissions granted to a profile member directly, with no role
 * in between. `permissions` (zone name → bitfield) is the full desired set: a
 * zone that is absent or 0 loses its grant. The bits are unioned with the bits
 * of the member's roles. Returns the resulting direct permissions.
 *
 * @throws ValidationError when the member is the public sentinel.
 */
export const updateProfileUserPermissions = async ({
  user,
  profileUserId,
  permissions,
}: {
  user: AccessUser;
  profileUserId: string;
  permissions: ProfileUserPermissions;
}): Promise<ProfileUserPermissions> => {
  const targetProfileUser = await db.query.profileUsers.findFirst({
    where: { id: profileUserId },
    columns: { profileId: true, authUserId: true },
    with: { profile: { columns: { type: true } } },
  });

  if (!targetProfileUser) {
    throw new NotFoundError('Profile user', profileUserId);
  }

  const { profileId, authUserId } = targetProfileUser;

  await assertProfileAdmin({ user, profileId });

  const directPermissions = await db.transaction((tx) =>
    setProfileUserPermissions({ tx, profileUserId, permissions }),
  );

  await invalidateProfileUserAccessCache({ authUserId, profileId });

  if (targetProfileUser.profile.type === EntityType.DECISION) {
    // Review assignments follow the member's REVIEW bit; the consumer
    // re-derives eligibility from the database, so no role ids are needed.
    emitDecisionMemberRolesChanged({
      decisionProfileId: profileId,
      authUserId,
      addedRoleIds: [],
      removedRoleIds: [],
    });
  }

  return directPermissions;
};
