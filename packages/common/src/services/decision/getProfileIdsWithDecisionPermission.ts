import { GLOBAL_USER_PUBLIC } from '@op/core';
import {
  and,
  db,
  eq,
  exists,
  inArray,
  isNotNull,
  ne,
  or,
  sql,
} from '@op/db/client';
import {
  accessZones,
  profileUserPermissionsOnAccessZones,
  profileUserToAccessRoles,
  profileUsers,
  users,
} from '@op/db/schema';
import { alias } from 'drizzle-orm/pg-core';

import {
  type AccessPhase,
  getCurrentPhase,
} from '../access/currentPhaseAccess';
import {
  pickEffectivePermissionRows,
  zonePermissionsWhere,
} from '../access/utils';
import { PHASE_INVITEE_PERMISSION_MASK } from './permissions';
import { getOpenPhasePermission } from './utils/phaseInviteePermissions';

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
 * A member also holds what a phase gives them, as `getProfileAccessRoles`
 * reads it. Omit `phase` to count the decision's current phase; pass `null` to
 * count none.
 */
export async function getProfileIdsWithDecisionPermission(params: {
  decisionProfileId: string;
  permission: number;
  phase?: AccessPhase | null;
}): Promise<string[]> {
  const selectProfileIds = await prepareDecisionPermissionHolders(params);
  const rows = await selectProfileIds();

  return rows.map((r) => r.profileId).filter((id): id is string => id != null);
}

/**
 * Reads what the holder query depends on, and returns the query unrun, for a
 * caller that needs the holders as a subquery. Takes what
 * `getProfileIdsWithDecisionPermission` takes.
 */
export async function prepareDecisionPermissionHolders({
  decisionProfileId,
  permission,
  phase,
}: {
  decisionProfileId: string;
  permission: number;
  phase?: AccessPhase | null;
}) {
  // A phase counts for the bits `listCurrentPhaseRoles` forwards, no others.
  const phasePermission = permission & PHASE_INVITEE_PERMISSION_MASK;
  const getCountedPhase = async () => {
    if (phasePermission === 0) {
      return null;
    }
    return phase === undefined ? getCurrentPhase(decisionProfileId) : phase;
  };

  const [countedPhase, zonePermissionRows] = await Promise.all([
    getCountedPhase(),
    // Nobody holds none of the bits, so no role is read for it.
    permission === 0
      ? []
      : db.query.accessRolePermissionsOnAccessZones.findMany({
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
        }),
  ]);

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

  // A phase that is not invite-only gives its actions to every member.
  const isOpenToMembers =
    countedPhase !== null &&
    !countedPhase.inviteOnly &&
    (getOpenPhasePermission(countedPhase.rules) & phasePermission) !== 0;
  const holdsPhasePermission = countedPhase?.inviteOnly
    ? exists(
        db
          .select({ holds: sql`1` })
          .from(phaseMembers)
          .innerJoin(
            profileUserPermissionsOnAccessZones,
            eq(
              profileUserPermissionsOnAccessZones.profileUserId,
              phaseMembers.id,
            ),
          )
          .innerJoin(
            accessZones,
            eq(
              accessZones.id,
              profileUserPermissionsOnAccessZones.accessZoneId,
            ),
          )
          .where(
            and(
              eq(phaseMembers.profileId, countedPhase.profileId),
              eq(phaseMembers.authUserId, profileUsers.authUserId),
              eq(accessZones.name, 'decisions'),
              sql`(${profileUserPermissionsOnAccessZones.permission} & ${phasePermission}) <> 0`,
            ),
          ),
      )
    : undefined;

  // profileUsers (decision membership) → users (personal profileId), kept when
  // a role assignment or a direct permission row grants one of the bits.
  // A function: awaiting a query runs it.
  return () =>
    db
      .selectDistinct({ profileId: users.profileId })
      .from(profileUsers)
      .innerJoin(users, eq(profileUsers.authUserId, users.authUserId))
      .where(
        and(
          eq(profileUsers.profileId, decisionProfileId),
          ne(profileUsers.authUserId, GLOBAL_USER_PUBLIC),
          isNotNull(users.profileId),
          permission === 0 ? sql`false` : undefined,
          isOpenToMembers
            ? undefined
            : or(
                holdsRolePermission,
                holdsDirectPermission,
                holdsPhasePermission,
              ),
        ),
      );
}
