import { and, db, eq, inArray, sql } from '@op/db/client';
import { processInstances, processPhases, profiles } from '@op/db/schema';
import type { NormalizedRole } from 'access-zones';

import type { PhaseRules } from '../decision/schemas/types';
import { getPhaseActionBit } from '../decision/utils/phaseInviteePermissions';
import {
  type CurrentPhaseAccess,
  type InviteOnlyPhase,
  PHASE_PERMISSIONS_ROLE_ID,
  PHASE_PERMISSIONS_ROLE_NAME,
} from './applyCurrentPhaseAccess';
import { type AccessUser, resolveAccountUserId } from './cacheKeys';
import { memoize } from './requestCache';
import { getNormalizedDirectPermissions } from './utils';

/**
 * The current phase of each given decision profile, for the decisions whose
 * current phase is invite-only. A profile that is not a decision, a decision
 * whose current phase is open, and a legacy decision with no phase rows have
 * no entry.
 */
export const listCurrentInviteOnlyPhases = async ({
  profileIds,
}: {
  profileIds: string[];
}): Promise<Map<string, InviteOnlyPhase>> => {
  if (profileIds.length === 0) {
    return new Map();
  }

  // db.select: the current phase is matched on a JSON key with a fallback to
  // the phase profile's slug, which the relational API cannot express.
  const rows = await db
    .select({
      decisionProfileId: processInstances.profileId,
      phaseProfileId: processPhases.profileId,
      data: processPhases.data,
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
        sql`${processPhases.data} @> '{"inviteOnly": true}'::jsonb`,
      ),
    );

  const phases = new Map<string, InviteOnlyPhase>();
  for (const row of rows) {
    if (row.decisionProfileId) {
      phases.set(row.decisionProfileId, toInviteOnlyPhase(row));
    }
  }
  return phases;
};

/** Reads a phase row as an invite-only phase. The caller checks `inviteOnly`. */
export const toInviteOnlyPhase = ({
  phaseProfileId,
  data,
}: {
  phaseProfileId: string;
  data: unknown;
}): InviteOnlyPhase => ({
  phaseProfileId,
  actionBit: getPhaseActionBit(hasPhaseRules(data) ? data : {}),
});

/**
 * What the current phase changes about the caller's access to each given
 * decision profile. See {@link listCurrentInviteOnlyPhases} for the profiles
 * that have no entry.
 *
 * Read from the database on every request: the current phase moves with each
 * transition, so the result is never put in the durable access cache.
 */
export const listCurrentPhaseAccess = async ({
  user,
  profileIds,
}: {
  user?: AccessUser;
  profileIds: string[];
}): Promise<Map<string, CurrentPhaseAccess>> => {
  const phases = await listCurrentInviteOnlyPhases({ profileIds });
  const accountUserId = resolveAccountUserId(user);
  if (phases.size === 0 || !accountUserId) {
    return phases;
  }

  const memberships = await db.query.profileUsers.findMany({
    where: {
      profileId: {
        in: [...phases.values()].map((phase) => phase.phaseProfileId),
      },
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

  const inviteeRolesByPhaseProfileId = new Map<string, NormalizedRole[]>();
  for (const membership of memberships) {
    inviteeRolesByPhaseProfileId.set(membership.profileId, [
      ...(inviteeRolesByPhaseProfileId.get(membership.profileId) ?? []),
      ...getNormalizedDirectPermissions(membership.zonePermissions).map(
        (role) => ({
          ...role,
          id: PHASE_PERMISSIONS_ROLE_ID,
          name: PHASE_PERMISSIONS_ROLE_NAME,
        }),
      ),
    ]);
  }

  return new Map(
    [...phases].map(([decisionProfileId, phase]) => [
      decisionProfileId,
      {
        ...phase,
        inviteeRoles: inviteeRolesByPhaseProfileId.get(phase.phaseProfileId),
      },
    ]),
  );
};

/** {@link listCurrentPhaseAccess} for one profile, memoized per request. */
export const getCurrentPhaseAccess = memoize(
  async ({
    user,
    profileId,
  }: {
    user?: AccessUser;
    profileId: string;
  }): Promise<CurrentPhaseAccess | undefined> =>
    (await listCurrentPhaseAccess({ user, profileIds: [profileId] })).get(
      profileId,
    ),
  ({ user, profileId }) => `${profileId}:${resolveAccountUserId(user) ?? ''}`,
);

const hasPhaseRules = (value: unknown): value is { rules?: PhaseRules } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
