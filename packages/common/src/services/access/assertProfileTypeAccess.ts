import { db } from '@op/db/client';
import { EntityType, profiles } from '@op/db/schema';
import type { AccessZonePermission, NormalizedRole } from 'access-zones';
import { assertAccess, permission } from 'access-zones';
import { inArray } from 'drizzle-orm';

import { UnauthorizedError, ValidationError } from '../../utils/error';
import { applyCurrentPhaseAccess } from './applyCurrentPhaseAccess';
import { listCurrentPhaseAccess } from './currentPhaseAccess';
import { type AccessUser, resolveAccessUserIds } from './index';
import {
  getNormalizedDirectPermissions,
  getNormalizedRoles,
  zonePermissionsWhere,
} from './utils';

// Per-profile-type permission policy. Omitting a type from the record means
// that type is NOT gated — the caller is opting into lenient pass-through
// for, e.g., regular org or individual profiles.
export type ProfileTypePolicies = Partial<
  Record<Exclude<EntityType, EntityType.PHASE>, AccessZonePermission>
>;

export type AssertProfileTypeAccessOptions = {
  user?: AccessUser;
  profileIds: string[];
  policies: ProfileTypePolicies;
};

// Authorizes a user against a list of profiles, dispatching on profile type.
// Two batched queries: one for profile types, one for the user's profileUser
// rows (with role graph) across every gated profile. Profile ADMIN always
// satisfies the check. Types not present in `policies` are treated as no-op
// (lenient), except PHASE, which always throws.
export const assertProfileTypeAccess = async ({
  user,
  profileIds,
  policies,
}: AssertProfileTypeAccessOptions) => {
  const uniqueProfileIds = [...new Set(profileIds)];
  if (uniqueProfileIds.length === 0) {
    return;
  }

  const profileRows = await db
    .select({ id: profiles.id, type: profiles.type })
    .from(profiles)
    .where(inArray(profiles.id, uniqueProfileIds));

  if (profileRows.length !== uniqueProfileIds.length) {
    throw new ValidationError('One or more profileIds do not exist');
  }

  const gatedRows = profileRows.flatMap((row) => {
    // `enumToPgEnum` widens enum columns to `string`; narrowing here until
    // the helper preserves literal types.
    const type = row.type as EntityType;
    // No policy fits a phase: view and manage resolve against its decision.
    if (type === EntityType.PHASE) {
      throw new UnauthorizedError('You do not have access to this profile');
    }
    const requiredPermission = policies[type];
    return requiredPermission ? [{ id: row.id, type, requiredPermission }] : [];
  });
  if (gatedRows.length === 0) {
    return;
  }

  // A caller's effective access is the union of their own grants and any
  // public (GLOBAL_USER_PUBLIC) grant; a no-JWT caller resolves only the public
  // sentinel. Never a raw undefined (fail-open).
  const authUserIds = resolveAccessUserIds(user);

  const profileUsers = await db.query.profileUsers.findMany({
    where: {
      authUserId: { in: authUserIds },
      profileId: { in: gatedRows.map((row) => row.id) },
    },
    with: {
      roles: {
        with: {
          accessRole: {
            with: {
              zonePermissions: {
                // Narrowed to the whole batch; getNormalizedRoles scopes
                // each profileUser's rows to its own profile.
                where: zonePermissionsWhere(gatedRows.map((row) => row.id)),
                with: { accessZone: true },
              },
            },
          },
        },
      },
      zonePermissions: { with: { accessZone: { columns: { name: true } } } },
    },
  });

  // Merge roles across the caller's own and public grants per profile.
  const rolesByProfileId = new Map<string, NormalizedRole[]>();
  const memberProfileIds = new Set<string>();
  for (const profileUser of profileUsers) {
    if (profileUser.authUserId === user?.id) {
      memberProfileIds.add(profileUser.profileId);
    }
    const existing = rolesByProfileId.get(profileUser.profileId) ?? [];
    rolesByProfileId.set(profileUser.profileId, [
      ...existing,
      ...getNormalizedRoles(profileUser.roles, {
        profileId: profileUser.profileId,
      }),
      ...getNormalizedDirectPermissions(profileUser.zonePermissions),
    ]);
  }

  // A decision's roles are the ones in effect in its current phase.
  const phaseAccessByProfileId = await listCurrentPhaseAccess({
    user,
    profileIds: gatedRows
      .filter((row) => row.type === EntityType.DECISION)
      .map((row) => row.id),
  });

  for (const row of gatedRows) {
    assertAccess(
      [{ profile: permission.ADMIN }, row.requiredPermission],
      applyCurrentPhaseAccess({
        roles: rolesByProfileId.get(row.id) ?? [],
        phaseAccess: phaseAccessByProfileId.get(row.id),
        isMember: memberProfileIds.has(row.id),
      }),
    );
  }
};
