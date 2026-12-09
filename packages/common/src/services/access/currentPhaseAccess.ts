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
import type { PhaseRules } from '../decision/schemas/types';
import { getOpenPhasePermission } from '../decision/utils/phaseInviteePermissions';
import { type AccessUser, resolveAccountUserId } from './cacheKeys';
import { memoize } from './requestCache';

// The current phase is matched on a JSON key, or on the phase profile's slug.
const isCurrentPhase = () =>
  sql`coalesce(${processPhases.data}->>'phaseId', ${profiles.slug}) = ${processInstances.currentStateId}`;

// Functions, as `isCurrentPhase` is: a test that mocks the client can still load this module.
const selectPhaseRules = () =>
  sql<PhaseRules | null>`${processPhases.data}->'rules'`;
// Mirrors `isInviteOnlyPhase`.
const selectIsInviteOnly = () =>
  sql<boolean>`${processPhases.data}->'inviteOnly' is distinct from 'false'::jsonb`;

export type AccessPhase = {
  profileId: string;
  rules?: PhaseRules | null;
  inviteOnly: boolean;
};

/** The current phase of a decision. */
export const getCurrentPhase = async (
  decisionProfileId: string,
): Promise<AccessPhase | null> => {
  // db.select: the relational API cannot express the current phase match.
  const [row] = await db
    .select({
      profileId: processPhases.profileId,
      rules: selectPhaseRules(),
      inviteOnly: selectIsInviteOnly(),
    })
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

  return row ?? null;
};

/**
 * What the current phase of each decision gives the caller, when they are a
 * member of it: the actions of a phase that is not invite-only, or what they
 * hold on an invite-only phase. Masked to `PHASE_INVITEE_PERMISSION_MASK`.
 * Never cached: the current phase moves with each transition.
 */
export const listCurrentPhaseRoles = async ({
  user,
  profileIds,
}: {
  user?: AccessUser;
  profileIds: string[];
}): Promise<Map<string, AccessGrant[]>> => {
  // The public is never a member.
  const accountUserId = resolveAccountUserId(user);
  if (!accountUserId || profileIds.length === 0) {
    return new Map();
  }

  const phaseMembers = alias(profileUsers, 'phase_members');
  const inviteePermission = db
    .select({
      permission: sql`bit_or(${profileUserPermissionsOnAccessZones.permission})`,
    })
    .from(phaseMembers)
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
      and(
        eq(phaseMembers.profileId, processPhases.profileId),
        eq(phaseMembers.authUserId, accountUserId),
      ),
    );

  // db.select: the relational API cannot express the current phase match.
  const rows = await db
    .select({
      decisionProfileId: processInstances.profileId,
      rules: selectPhaseRules(),
      inviteOnly: selectIsInviteOnly(),
      inviteePermission: sql`coalesce((${inviteePermission}), 0)`.mapWith(
        Number,
      ),
    })
    .from(processInstances)
    .innerJoin(
      processPhases,
      eq(processPhases.processInstanceId, processInstances.id),
    )
    .innerJoin(profiles, eq(profiles.id, processPhases.profileId))
    .innerJoin(
      profileUsers,
      and(
        eq(profileUsers.profileId, processInstances.profileId),
        eq(profileUsers.authUserId, accountUserId),
      ),
    )
    .where(
      and(inArray(processInstances.profileId, profileIds), isCurrentPhase()),
    );

  // Joined, not replaced: a decision profile can come back in more than one row.
  const permissionByProfileId = new Map<string, number>();
  for (const row of rows) {
    if (!row.decisionProfileId) {
      continue;
    }
    const decisions =
      (row.inviteOnly
        ? row.inviteePermission
        : getOpenPhasePermission(row.rules)) & PHASE_INVITEE_PERMISSION_MASK;
    permissionByProfileId.set(
      row.decisionProfileId,
      (permissionByProfileId.get(row.decisionProfileId) ?? 0) | decisions,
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
