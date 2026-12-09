import { and, db, eq, inArray, isNull, sql } from '@op/db/client';
import {
  ProcessStatus,
  processInstances,
  processPhases,
  profileInvites,
  profileUsers,
  users,
} from '@op/db/schema';
import {
  type AccessZonePermissionInput,
  type RoleOrGrant,
  checkPermission,
  permission,
} from 'access-zones';
import { z } from 'zod';

import { UnauthorizedError } from '../../utils';
import {
  type AccessUser,
  getProfileAccessRoles,
  hasInstanceOrgFallbackAccess,
  resolveAccountUserId,
} from '../access';
import { memoize } from '../access/requestCache';
import { isDecisionPublic } from './isDecisionPublic';

type DecisionViewInstance = {
  profileId: string | null;
  ownerProfileId: string | null;
  /** Widened to `string` by `enumToPgEnum`; compared against `ProcessStatus`. */
  status: string | null;
  instanceData: unknown;
};

const closedInstanceDataSchema = z.object({
  config: z.object({ isPrivate: z.literal(true) }),
});

/**
 * Throws unless the caller can view the decision, and returns their roles on
 * its profile. Admins see every decision. A draft is seen by nobody else. A
 * closed decision is seen by phase invitees, by the public when it holds a
 * public grant, and through the org fallback. An open decision is seen by
 * anyone with `decisions: READ`, by phase invitees and through the org
 * fallback.
 *
 * The roles carry no grant for a phase invitee who is not a member, so a
 * caller reads its bits from them, never membership.
 *
 * @param orgFallbackPermissions - What the owning organization's member needs,
 *   as for `assertInstanceProfileAccess`. Omit it to admit no org member.
 */
export const assertDecisionViewAccess = async ({
  user,
  instance,
  orgFallbackPermissions,
  message = "You don't have access to do this",
}: {
  user?: AccessUser;
  instance: DecisionViewInstance;
  orgFallbackPermissions?: AccessZonePermissionInput;
  message?: string;
}): Promise<RoleOrGrant[]> => {
  const { profileId } = instance;
  if (!profileId) {
    throw new UnauthorizedError(message);
  }

  const roles = await getProfileAccessRoles({ user, profileId });

  if (
    checkPermission(
      [{ profile: permission.ADMIN }, { decisions: permission.ADMIN }],
      roles,
    )
  ) {
    return roles;
  }

  if (instance.status === ProcessStatus.DRAFT) {
    throw new UnauthorizedError(message);
  }

  const isClosed = closedInstanceDataSchema.safeParse(
    instance.instanceData,
  ).success;

  if (isClosed) {
    if (await isDecisionPublic({ profileId })) {
      return roles;
    }
  } else if (checkPermission({ decisions: permission.READ }, roles)) {
    return roles;
  }

  if (
    orgFallbackPermissions &&
    (await hasInstanceOrgFallbackAccess({
      user,
      ownerProfileId: instance.ownerProfileId,
      permissions: orgFallbackPermissions,
    }))
  ) {
    return roles;
  }

  if (await isPhaseInvitee({ user, decisionProfileId: profileId })) {
    return roles;
  }

  throw new UnauthorizedError(message);
};

/**
 * {@link assertDecisionViewAccess} with no org fallback, for each decision
 * whose profile is among `profileIds`. Other profiles are left to the caller.
 */
export const assertDecisionProfilesViewAccess = async ({
  user,
  profileIds,
}: {
  user?: AccessUser;
  profileIds: string[];
}): Promise<void> => {
  if (profileIds.length === 0) {
    return;
  }

  const instances = await db.query.processInstances.findMany({
    where: { profileId: { in: profileIds } },
    columns: {
      profileId: true,
      ownerProfileId: true,
      status: true,
      instanceData: true,
    },
  });

  await Promise.all(
    instances.map((instance) => assertDecisionViewAccess({ user, instance })),
  );
};

/**
 * Whether the caller is on a phase of the decision, or holds a pending invite
 * to one sent to their account's email. Memoized per request.
 */
const isPhaseInvitee = memoize(
  async ({
    user,
    decisionProfileId,
  }: {
    user?: AccessUser;
    decisionProfileId: string;
  }): Promise<boolean> => {
    const accountUserId = resolveAccountUserId(user);
    if (!accountUserId) {
      return false;
    }

    const phaseProfileIds = db
      .select({ profileId: processPhases.profileId })
      .from(processPhases)
      .innerJoin(
        processInstances,
        eq(processInstances.id, processPhases.processInstanceId),
      )
      .where(eq(processInstances.profileId, decisionProfileId));

    const [phaseMembers, pendingInvites] = await Promise.all([
      db
        .select({ id: profileUsers.id })
        .from(profileUsers)
        .where(
          and(
            eq(profileUsers.authUserId, accountUserId),
            inArray(profileUsers.profileId, phaseProfileIds),
          ),
        )
        .limit(1),
      db
        .select({ id: profileInvites.id })
        .from(profileInvites)
        .innerJoin(users, eq(profileInvites.email, sql`lower(${users.email})`))
        .where(
          and(
            eq(users.authUserId, accountUserId),
            isNull(profileInvites.acceptedOn),
            inArray(profileInvites.profileId, phaseProfileIds),
          ),
        )
        .limit(1),
    ]);

    return phaseMembers.length > 0 || pendingInvites.length > 0;
  },
  ({ user, decisionProfileId }) =>
    `${decisionProfileId}:${resolveAccountUserId(user) ?? ''}`,
);
