import { GLOBAL_USER_PUBLIC } from '@op/core';
import { and, db, eq, exists, inArray, ne, or, sql } from '@op/db/client';
import {
  accessZones,
  profileUserPermissionsOnAccessZones,
  profileUserToAccessRoles,
  profileUsers,
  users,
} from '@op/db/schema';

import {
  pickEffectivePermissionRows,
  zonePermissionsWhere,
} from '../access/utils';

/**
 * Personal profile ids of every member of the decision profile holding any of
 * the given decisions-zone permission bits, through a role or through a
 * permission granted to the member directly. The public sentinel is not a
 * person, so it is left out; `isDecisionPublic` answers for it.
 *
 * Role permission rows are profile-scoped: global rows (profileId IS NULL) are
 * the baseline, and a row scoped to the decision profile overrides them.
 * Direct rows have no scope and no override.
 */
export async function getProfileIdsWithDecisionPermission({
  decisionProfileId,
  permission,
}: {
  decisionProfileId: string;
  permission: number;
}): Promise<string[]> {
  const zonePermissionRows =
    await db.query.accessRolePermissionsOnAccessZones.findMany({
      where: {
        accessZone: { name: 'decisions' },
        ...zonePermissionsWhere(decisionProfileId),
        accessRole: {
          OR: [
            { profileId: { isNull: true } },
            { profileId: decisionProfileId },
          ],
        },
      },
      columns: { accessRoleId: true, permission: true, profileId: true },
    });

  const roleIds = pickEffectivePermissionRows(
    zonePermissionRows,
    (row) => row.accessRoleId,
    decisionProfileId,
  )
    .filter((row) => (row.permission & permission) !== 0)
    .map((row) => row.accessRoleId);

  const holdsDirectPermission = exists(
    db
      .select({ holds: sql`1` })
      .from(profileUserPermissionsOnAccessZones)
      .innerJoin(
        accessZones,
        eq(accessZones.id, profileUserPermissionsOnAccessZones.accessZoneId),
      )
      .where(
        and(
          eq(
            profileUserPermissionsOnAccessZones.profileUserId,
            profileUsers.id,
          ),
          eq(accessZones.name, 'decisions'),
          sql`(${profileUserPermissionsOnAccessZones.permission} & ${permission}) <> 0`,
        ),
      ),
  );

  const holdsRolePermission =
    roleIds.length > 0
      ? exists(
          db
            .select({ holds: sql`1` })
            .from(profileUserToAccessRoles)
            .where(
              and(
                eq(profileUserToAccessRoles.profileUserId, profileUsers.id),
                inArray(profileUserToAccessRoles.accessRoleId, roleIds),
              ),
            ),
        )
      : undefined;

  // profileUsers (decision membership) → users (personal profileId), kept when
  // a role assignment or a direct permission row grants one of the bits.
  const rows = await db
    .selectDistinct({ profileId: users.profileId })
    .from(profileUsers)
    .innerJoin(users, eq(profileUsers.authUserId, users.authUserId))
    .where(
      and(
        eq(profileUsers.profileId, decisionProfileId),
        ne(profileUsers.authUserId, GLOBAL_USER_PUBLIC),
        or(holdsRolePermission, holdsDirectPermission),
      ),
    );

  return rows.map((r) => r.profileId).filter((id): id is string => id != null);
}
