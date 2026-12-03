import { GLOBAL_USER_PUBLIC } from '@op/core';
import { type TransactionType, and, eq, notInArray, sql } from '@op/db/client';
import {
  profileUserPermissionsOnAccessZones,
  profileUsers,
} from '@op/db/schema';

import { NotFoundError, ValidationError } from '../../utils/error';
import {
  type ProfileUserPermissions,
  profileUserPermissionsSchema,
} from './schemas/profileUserPermissions';

/**
 * Replaces the permissions granted to a profile member directly with
 * `permissions` (zone name → bitfield). A zone that is absent or 0 loses its
 * row. Returns the resulting direct permissions.
 *
 * Makes NO access check, so never call it from a router: the calling service
 * authorizes first. After the transaction commits, the caller must also call
 * `invalidateProfileUserAccessCache` for the member.
 *
 * @throws ValidationError for a bitfield that is not a non-negative integer, a
 *   zone name that does not exist, or the public sentinel as the member.
 * @throws NotFoundError when the profile user no longer exists.
 */
export const setProfileUserPermissions = async ({
  tx,
  profileUserId,
  permissions,
}: {
  tx: TransactionType;
  profileUserId: string;
  permissions: ProfileUserPermissions;
}): Promise<ProfileUserPermissions> => {
  const parsed = profileUserPermissionsSchema.safeParse(permissions);
  if (!parsed.success) {
    throw new ValidationError(
      'permissions must map each zone name to a non-negative integer bitfield',
    );
  }

  const zoneNames = Object.keys(parsed.data);
  const zones =
    zoneNames.length > 0
      ? await tx.query.accessZones.findMany({
          where: { name: { in: zoneNames } },
          columns: { id: true, name: true },
        })
      : [];
  const zoneIdByName = new Map(zones.map((zone) => [zone.name, zone.id]));

  const unknownZoneNames = zoneNames.filter((name) => !zoneIdByName.has(name));
  if (unknownZoneNames.length > 0) {
    throw new ValidationError(
      `permissions names unknown zone(s): ${unknownZoneNames.join(', ')}`,
    );
  }

  // Serializes concurrent replacements for one member, which would otherwise
  // interleave into a mix of both sets.
  const [lockedProfileUser] = await tx
    .select({ authUserId: profileUsers.authUserId })
    .from(profileUsers)
    .where(eq(profileUsers.id, profileUserId))
    .for('update');
  if (!lockedProfileUser) {
    throw new NotFoundError('Profile user', profileUserId);
  }
  // A grant to the public sentinel reaches every caller. The public grant is
  // a role, written by the public access services, which cap its bits.
  if (lockedProfileUser.authUserId === GLOBAL_USER_PUBLIC) {
    throw new ValidationError(
      'Cannot grant permissions to the public directly',
    );
  }

  const rows = Object.entries(parsed.data).flatMap(([zoneName, permission]) => {
    const accessZoneId = zoneIdByName.get(zoneName);
    return accessZoneId && permission !== 0
      ? [{ profileUserId, accessZoneId, permission }]
      : [];
  });

  const ofProfileUser = eq(
    profileUserPermissionsOnAccessZones.profileUserId,
    profileUserId,
  );
  await tx.delete(profileUserPermissionsOnAccessZones).where(
    rows.length > 0
      ? and(
          ofProfileUser,
          notInArray(
            profileUserPermissionsOnAccessZones.accessZoneId,
            rows.map((row) => row.accessZoneId),
          ),
        )
      : ofProfileUser,
  );

  if (rows.length > 0) {
    await tx
      .insert(profileUserPermissionsOnAccessZones)
      .values(rows)
      .onConflictDoUpdate({
        target: [
          profileUserPermissionsOnAccessZones.profileUserId,
          profileUserPermissionsOnAccessZones.accessZoneId,
        ],
        set: { permission: sql`excluded.permission` },
      });
  }

  return Object.fromEntries(
    Object.entries(parsed.data).filter(([, permission]) => permission !== 0),
  );
};
