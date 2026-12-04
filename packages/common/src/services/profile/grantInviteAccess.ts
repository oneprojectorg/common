import type { TransactionType } from '@op/db/client';
import { type ProfileInvite, profileUserToAccessRoles } from '@op/db/schema';

import { setProfileUserPermissions } from '../access/setProfileUserPermissions';

/**
 * Gives a new member what their invite grants: the invite's role, or for a
 * role-less invite `metadata.permissions` as direct permissions. An invite
 * with neither grants nothing.
 *
 * Makes NO access check. The caller invalidates the member's access cache
 * after the transaction commits.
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

  const permissions = invite.metadata?.permissions;
  if (permissions) {
    await setProfileUserPermissions({ tx, profileUserId, permissions });
  }
};
