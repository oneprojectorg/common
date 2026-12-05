import { GLOBAL_USER_PUBLIC } from '@op/core';
import { and, db, eq, exists, inArray, ne, or, sql } from '@op/db/client';
import {
  accessZones,
  profileUserPermissionsOnAccessZones,
  profileUserToAccessRoles,
  profileUsers,
  users,
} from '@op/db/schema';
import { permission } from 'access-zones';
import { alias } from 'drizzle-orm/pg-core';

import type { InviteOnlyPhase } from '../access/applyCurrentPhaseAccess';
import { listCurrentInviteOnlyPhases } from '../access/currentPhaseAccess';
import {
  pickEffectivePermissionRows,
  zonePermissionsWhere,
} from '../access/utils';

const phaseMembers = alias(profileUsers, 'phase_members');

/**
 * Personal profile ids of every member of the decision profile holding any of
 * the given decisions-zone permission bits, through a role or through a
 * permission granted to the member directly. The public sentinel is not a
 * person, so it is left out; `isDecisionPublic` answers for it.
 *
 * Role permission rows are profile-scoped: global rows (profileId IS NULL) are
 * the baseline, and a row scoped to the decision profile overrides them.
 * Direct rows have no scope and no override.
 *
 * The holders are the ones `applyCurrentPhaseAccess` admits. While
 * `inviteOnlyPhase` is in effect its action bit is held only by the phase's
 * invitees and by the members who are admins of the decision. Omit `inviteOnlyPhase`
 * to judge by the decision's current phase; pass `null` for no phase.
 */
export async function getProfileIdsWithDecisionPermission({
  decisionProfileId,
  permission: requested,
  inviteOnlyPhase,
}: {
  decisionProfileId: string;
  permission: number;
  inviteOnlyPhase?: InviteOnlyPhase | null;
}): Promise<string[]> {
  const [zonePermissionRows, phase] = await Promise.all([
    db.query.accessRolePermissionsOnAccessZones.findMany({
      where: {
        accessZone: { name: { in: ['decisions', 'profile'] } },
        ...zonePermissionsWhere(decisionProfileId),
        accessRole: {
          OR: [
            { profileId: { isNull: true } },
            { profileId: decisionProfileId },
          ],
        },
      },
      columns: { accessRoleId: true, permission: true, profileId: true },
      with: { accessZone: { columns: { name: true } } },
    }),
    inviteOnlyPhase === undefined
      ? listCurrentInviteOnlyPhases({ profileIds: [decisionProfileId] }).then(
          (phases) => phases.get(decisionProfileId) ?? null,
        )
      : inviteOnlyPhase,
  ]);

  const effectiveRows = pickEffectivePermissionRows(
    zonePermissionRows,
    (row) => `${row.accessRoleId}:${row.accessZone.name}`,
    decisionProfileId,
  );

  // Whether a `profile_users` row holds any bit of `mask` in the zone,
  // directly or through a role.
  const holdsAny = (
    mask: number,
    ofProfileUser: typeof profileUsers | typeof phaseMembers = profileUsers,
    zoneName: 'decisions' | 'profile' = 'decisions',
  ) => {
    if (mask === 0) {
      return sql`false`;
    }

    const roleIds = effectiveRows
      .filter(
        (row) =>
          row.accessZone.name === zoneName && (row.permission & mask) !== 0,
      )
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
              ofProfileUser.id,
            ),
            eq(accessZones.name, zoneName),
            sql`(${profileUserPermissionsOnAccessZones.permission} & ${mask}) <> 0`,
          ),
        ),
    );

    // Roles are granted on the decision; a phase's profile holds direct rows only.
    const holdsRolePermission =
      roleIds.length > 0 && ofProfileUser === profileUsers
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

    return or(holdsRolePermission, holdsDirectPermission);
  };

  const restricted = phase ? requested & phase.actionBit : 0;

  const holdsRequested = phase
    ? or(
        holdsAny(requested & ~restricted),
        // The admins `applyCurrentPhaseAccess` leaves untouched.
        and(
          holdsAny(restricted),
          or(
            holdsAny(permission.ADMIN),
            holdsAny(permission.ADMIN, profileUsers, 'profile'),
          ),
        ),
        exists(
          db
            .select({ holds: sql`1` })
            .from(phaseMembers)
            .where(
              and(
                eq(phaseMembers.profileId, phase.phaseProfileId),
                eq(phaseMembers.authUserId, profileUsers.authUserId),
                holdsAny(requested, phaseMembers),
              ),
            ),
        ),
      )
    : holdsAny(requested);

  // profileUsers (decision membership) → users (personal profileId), kept when
  // the member holds one of the bits.
  const rows = await db
    .selectDistinct({ profileId: users.profileId })
    .from(profileUsers)
    .innerJoin(users, eq(profileUsers.authUserId, users.authUserId))
    .where(
      and(
        eq(profileUsers.profileId, decisionProfileId),
        ne(profileUsers.authUserId, GLOBAL_USER_PUBLIC),
        holdsRequested,
      ),
    );

  return rows.map((r) => r.profileId).filter((id): id is string => id != null);
}
