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
 * Replaces a member's direct permissions. A zone that is absent or 0 loses its
 * row.
 *
 * Makes NO access check. The caller authorizes first, and invalidates the
 * member's access cache after the commit.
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
  const knownZoneNames = new Set(zones.map((zone) => zone.name));

  const unknownZoneNames = zoneNames.filter(
    (name) => !knownZoneNames.has(name),
  );
  if (unknownZoneNames.length > 0) {
    throw new ValidationError(
      `permissions names unknown zone(s): ${unknownZoneNames.join(', ')}`,
    );
  }

  // Two replacements for one member must not interleave.
  const [lockedProfileUser] = await tx
    .select({ authUserId: profileUsers.authUserId })
    .from(profileUsers)
    .where(eq(profileUsers.id, profileUserId))
    .for('update');
  if (!lockedProfileUser) {
    throw new NotFoundError('Profile user', profileUserId);
  }
  // A grant to the public sentinel would reach every caller.
  if (lockedProfileUser.authUserId === GLOBAL_USER_PUBLIC) {
    throw new ValidationError(
      'Cannot grant permissions to the public directly',
    );
  }

  const rows = zones.flatMap((zone) => {
    const permission = parsed.data[zone.name] ?? 0;
    return permission !== 0
      ? [{ profileUserId, accessZoneId: zone.id, permission }]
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
