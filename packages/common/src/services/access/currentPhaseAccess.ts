import { and, db, eq, inArray, sql } from '@op/db/client';
import {
  accessZones,
  processInstances,
  processPhases,
  profileUserPermissionsOnAccessZones,
  profileUsers,
  profiles,
} from '@op/db/schema';
import type { AccessGrant } from 'access-zones';
import { alias } from 'drizzle-orm/pg-core';

import { PHASE_INVITEE_PERMISSION_MASK } from '../decision/permissions';
import { type AccessUser, resolveAccountUserId } from './cacheKeys';
import { memoize } from './requestCache';

// The current phase is matched on a JSON key, or on the phase profile's slug.
const isCurrentPhase = () =>
  sql`coalesce(${processPhases.data}->>'phaseId', ${profiles.slug}) = ${processInstances.currentStateId}`;

/** The profile of the current phase of a decision. */
export const getCurrentPhaseProfileId = async (
  decisionProfileId: string,
): Promise<string | null> => {
  // db.select: the relational API cannot express the current phase match.
  const [row] = await db
    .select({ phaseProfileId: processPhases.profileId })
    .from(processInstances)
    .innerJoin(
      processPhases,
      eq(processPhases.processInstanceId, processInstances.id),
    )
    .innerJoin(profiles, eq(profiles.id, processPhases.profileId))
    .where(
      and(eq(processInstances.profileId, decisionProfileId), isCurrentPhase()),
    )
    .limit(1);

  return row?.phaseProfileId ?? null;
};

/**
 * What the caller holds on the current phase of each decision they are a member
 * of, masked to `PHASE_INVITEE_PERMISSION_MASK`. Never cached: the current
 * phase moves with each transition.
 */
export const listCurrentPhaseRoles = async ({
  user,
  profileIds,
}: {
  user?: AccessUser;
  profileIds: string[];
}): Promise<Map<string, AccessGrant[]>> => {
  // The public is never an invitee.
  const accountUserId = resolveAccountUserId(user);
  if (!accountUserId || profileIds.length === 0) {
    return new Map();
  }

  const decisionMembers = alias(profileUsers, 'decision_members');
  const phaseMembers = alias(profileUsers, 'phase_members');

  // db.select: the relational API cannot express the current phase match.
  const rows = await db
    .select({
      decisionProfileId: decisionMembers.profileId,
      permission: profileUserPermissionsOnAccessZones.permission,
    })
    .from(processInstances)
    .innerJoin(
      processPhases,
      eq(processPhases.processInstanceId, processInstances.id),
    )
    .innerJoin(profiles, eq(profiles.id, processPhases.profileId))
    .innerJoin(
      decisionMembers,
      and(
        eq(decisionMembers.profileId, processInstances.profileId),
        eq(decisionMembers.authUserId, accountUserId),
      ),
    )
    .innerJoin(
      phaseMembers,
      and(
        eq(phaseMembers.profileId, processPhases.profileId),
        eq(phaseMembers.authUserId, accountUserId),
      ),
    )
    .innerJoin(
      profileUserPermissionsOnAccessZones,
      eq(profileUserPermissionsOnAccessZones.profileUserId, phaseMembers.id),
    )
    .innerJoin(
      accessZones,
      and(
        eq(accessZones.id, profileUserPermissionsOnAccessZones.accessZoneId),
        eq(accessZones.name, 'decisions'),
      ),
    )
    .where(
      and(inArray(processInstances.profileId, profileIds), isCurrentPhase()),
    );

  const permissionByProfileId = new Map<string, number>();
  for (const { decisionProfileId, permission } of rows) {
    permissionByProfileId.set(
      decisionProfileId,
      (permissionByProfileId.get(decisionProfileId) ?? 0) |
        (permission & PHASE_INVITEE_PERMISSION_MASK),
    );
  }

  const rolesByProfileId = new Map<string, AccessGrant[]>();
  for (const [decisionProfileId, decisions] of permissionByProfileId) {
    if (decisions !== 0) {
      rolesByProfileId.set(decisionProfileId, [{ access: { decisions } }]);
    }
  }
  return rolesByProfileId;
};

/** {@link listCurrentPhaseRoles} for one profile, memoized per request. */
export const getCurrentPhaseRoles = memoize(
  async ({
    user,
    profileId,
  }: {
    user?: AccessUser;
    profileId: string;
  }): Promise<AccessGrant[]> =>
    (await listCurrentPhaseRoles({ user, profileIds: [profileId] })).get(
      profileId,
    ) ?? [],
  ({ user, profileId }) => `${profileId}:${resolveAccountUserId(user) ?? ''}`,
);
