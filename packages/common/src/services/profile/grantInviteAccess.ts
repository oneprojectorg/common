import type { TransactionType } from '@op/db/client';
import { type ProfileInvite, profileUserToAccessRoles } from '@op/db/schema';
import { logger } from '@op/logging';

import { profileUserPermissionsSchema } from '../access/schemas/profileUserPermissions';
import { setProfileUserPermissions } from '../access/setProfileUserPermissions';

/**
 * Gives a new member the role of their invite, or else its permissions.
 *
 * Makes NO access check. The caller invalidates the member's access cache
 * after the commit.
 */
export const grantInviteAccess = async ({
  tx,
  profileUserId,
  invite,
}: {
  tx: TransactionType;
  profileUserId: string;
  invite: Pick<ProfileInvite, 'accessRoleId' | 'metadata'>;
}): Promise<void> => {
  if (invite.accessRoleId) {
    await tx.insert(profileUserToAccessRoles).values({
      profileUserId,
      accessRoleId: invite.accessRoleId,
    });
    return;
  }

  if (invite.metadata?.permissions === undefined) {
    return;
  }

  const permissions = profileUserPermissionsSchema.safeParse(
    invite.metadata.permissions,
  );
  if (!permissions.success) {
    logger.warn('Invite permissions are invalid, granting nothing', {
      profileUserId,
    });
    return;
  }

  await setProfileUserPermissions({
    tx,
    profileUserId,
    permissions: permissions.data,
  });
};
