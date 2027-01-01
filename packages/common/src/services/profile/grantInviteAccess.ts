import { type TransactionType, eq } from '@op/db/client';
import {
  type ProfileInvite,
  accessZones,
  profileUserPermissionsOnAccessZones,
  profileUserToAccessRoles,
  profileUsers,
} from '@op/db/schema';
import { logger } from '@op/logging';

import {
  type ProfileUserPermissions,
  profileUserPermissionsSchema,
} from '../access/schemas/profileUserPermissions';
import { setProfileUserPermissions } from '../access/setProfileUserPermissions';

/**
 * Gives a member the role of their invite, or else adds its permissions to
 * the ones they hold.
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
    permissions: withHeldPermissions(
      permissions.data,
      await getHeldPermissions(tx, profileUserId),
    ),
  });
};

async function getHeldPermissions(
  tx: TransactionType,
  profileUserId: string,
): Promise<ProfileUserPermissions> {
  await tx
    .select({ id: profileUsers.id })
    .from(profileUsers)
    .where(eq(profileUsers.id, profileUserId))
    .for('update');
  const rows = await tx
    .select({
      zone: accessZones.name,
      permission: profileUserPermissionsOnAccessZones.permission,
    })
    .from(profileUserPermissionsOnAccessZones)
    .innerJoin(
      accessZones,
      eq(accessZones.id, profileUserPermissionsOnAccessZones.accessZoneId),
    )
    .where(
      eq(profileUserPermissionsOnAccessZones.profileUserId, profileUserId),
    );
  return Object.fromEntries(rows.map((row) => [row.zone, row.permission]));
}

function withHeldPermissions(
  invited: ProfileUserPermissions,
  held: ProfileUserPermissions,
): ProfileUserPermissions {
  const merged: ProfileUserPermissions = { ...held };
  for (const [zone, bits] of Object.entries(invited)) {
    merged[zone] = (merged[zone] ?? 0) | bits;
  }
  return merged;
}
