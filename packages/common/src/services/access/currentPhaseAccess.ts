import { and, db, eq, inArray, sql } from '@op/db/client';
import { processInstances, processPhases, profiles } from '@op/db/schema';
import type { NormalizedRole } from 'access-zones';

import { type AccessUser, resolveAccountUserId } from './cacheKeys';
import { memoize } from './requestCache';
import { getNormalizedDirectPermissions } from './utils';

/**
 * Id of the synthetic {@link NormalizedRole} that carries what a caller holds
 * on the current phase's profile. It is not an `access_roles.id` and never a
 * UUID.
 */
export const PHASE_PERMISSIONS_ROLE_ID = 'phase-permissions';
export const PHASE_PERMISSIONS_ROLE_NAME = 'Phase permissions';

/**
 * The profile of the current phase of each given decision profile. A profile
 * that is not a decision, and a legacy decision with no phase rows, have no
 * entry.
 */
export const listCurrentPhaseProfileIds = async ({
  profileIds,
}: {
  profileIds: string[];
}): Promise<Map<string, string>> => {
  if (profileIds.length === 0) {
    return new Map();
  }

  // db.select: the current phase is matched on a JSON key with a fallback to
  // the phase profile's slug, which the relational API cannot express.
  const rows = await db
    .select({
      decisionProfileId: processInstances.profileId,
      phaseProfileId: processPhases.profileId,
    })
    .from(processInstances)
    .innerJoin(
      processPhases,
      eq(processPhases.processInstanceId, processInstances.id),
    )
    .innerJoin(profiles, eq(profiles.id, processPhases.profileId))
    .where(
      and(
        inArray(processInstances.profileId, profileIds),
        sql`coalesce(${processPhases.data}->>'phaseId', ${profiles.slug}) = ${processInstances.currentStateId}`,
      ),
    );

  const phaseProfileIds = new Map<string, string>();
  for (const row of rows) {
    if (row.decisionProfileId) {
      phaseProfileIds.set(row.decisionProfileId, row.phaseProfileId);
    }
  }
  return phaseProfileIds;
};

/**
 * What the caller holds on the profile of the current phase of each given
 * decision profile, as roles to add to their roles on the decision. Only an
 * invitee of the current phase has an entry.
 *
 * The roles only add: a phase takes nothing from anyone, whether or not it is
 * invite-only, and a phase that is not current grants nothing. Add them only
 * for a caller who is a member of the decision, so an invitee who has not
 * accepted the decision invite gets nothing.
 *
 * Read from the database on every request: the current phase moves with each
 * transition, so the result is never put in the durable access cache.
 */
export const listCurrentPhaseRoles = async ({
  user,
  profileIds,
}: {
  user?: AccessUser;
  profileIds: string[];
}): Promise<Map<string, NormalizedRole[]>> => {
  // The public is never an invitee.
  const accountUserId = resolveAccountUserId(user);
  if (!accountUserId) {
    return new Map();
  }

  const phaseProfileIds = await listCurrentPhaseProfileIds({ profileIds });
  if (phaseProfileIds.size === 0) {
    return new Map();
  }

  const memberships = await db.query.profileUsers.findMany({
    where: {
      profileId: { in: [...phaseProfileIds.values()] },
      authUserId: accountUserId,
    },
    columns: { profileId: true },
    with: {
      zonePermissions: {
        columns: { permission: true },
        with: { accessZone: { columns: { name: true } } },
      },
    },
  });

  const rolesByPhaseProfileId = new Map<string, NormalizedRole[]>();
  for (const membership of memberships) {
    rolesByPhaseProfileId.set(membership.profileId, [
      ...(rolesByPhaseProfileId.get(membership.profileId) ?? []),
      ...getNormalizedDirectPermissions(membership.zonePermissions).map(
        (role) => ({
          ...role,
          id: PHASE_PERMISSIONS_ROLE_ID,
          name: PHASE_PERMISSIONS_ROLE_NAME,
        }),
      ),
    ]);
  }

  const rolesByDecisionProfileId = new Map<string, NormalizedRole[]>();
  for (const [decisionProfileId, phaseProfileId] of phaseProfileIds) {
    const roles = rolesByPhaseProfileId.get(phaseProfileId);
    if (roles) {
      rolesByDecisionProfileId.set(decisionProfileId, roles);
    }
  }
  return rolesByDecisionProfileId;
};

/** {@link listCurrentPhaseRoles} for one profile, memoized per request. */
export const getCurrentPhaseRoles = memoize(
  async ({
    user,
    profileId,
  }: {
    user?: AccessUser;
    profileId: string;
  }): Promise<NormalizedRole[]> =>
    (await listCurrentPhaseRoles({ user, profileIds: [profileId] })).get(
      profileId,
    ) ?? [],
  ({ user, profileId }) => `${profileId}:${resolveAccountUserId(user) ?? ''}`,
);
