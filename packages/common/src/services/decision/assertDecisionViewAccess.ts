import { and, db, eq, inArray, isNull, sql } from '@op/db/client';
import {
  ProcessStatus,
  processInstances,
  processPhases,
  profileInvites,
  profileUsers,
  proposals,
  users,
} from '@op/db/schema';
import {
  type AccessZonePermissionInput,
  type RoleOrGrant,
  checkPermission,
  permission,
} from 'access-zones';

import { UnauthorizedError } from '../../utils';
import {
  type AccessUser,
  getProfileAccessRoles,
  hasInstanceOrgFallbackAccess,
  isSignedInAccount,
  resolveAccountUserId,
} from '../access';
import { memoize } from '../access/requestCache';
import { isDecisionPublic } from './isDecisionPublic';

type DecisionViewInstance = {
  profileId: string | null;
};

/**
 * Throws unless the caller can view the decision, and returns their roles on
 * its profile. Admins see every decision. A draft is seen by nobody else. A
 * closed decision is seen by phase invitees, by the public when it holds a
 * public grant, and through the org fallback. An open decision is seen by
 * every signed-in account, by anyone with `decisions: READ` (the public grant
 * reaches signed-out callers), by phase invitees and through the org
 * fallback. A member of any of its proposals sees it like a phase invitee.
 *
 * The status and the open/closed setting are read from the database, never
 * from the caller's instance, which can come from a cache.
 *
 * The roles carry no grant for a phase invitee who is not a member, so a
 * caller reads its bits from them, never membership.
 *
 * @param orgFallbackPermissions - What the owning organization's member needs,
 *   as for `assertInstanceProfileAccess`. Omit it to admit no org member.
 * @param admitSignedInAccounts - Pass `false` on a path that acts on the
 *   decision, so an open decision admits only `decisions: READ`.
 */
export const assertDecisionViewAccess = async ({
  user,
  instance,
  orgFallbackPermissions,
  admitSignedInAccounts = true,
  message = "You don't have access to do this",
}: {
  user?: AccessUser;
  instance: DecisionViewInstance;
  orgFallbackPermissions?: AccessZonePermissionInput;
  admitSignedInAccounts?: boolean;
  message?: string;
}): Promise<RoleOrGrant[]> => {
  const { profileId } = instance;
  if (!profileId) {
    throw new UnauthorizedError(message);
  }

  const [visibility, roles] = await Promise.all([
    getDecisionVisibility(profileId),
    getProfileAccessRoles({ user, profileId }),
  ]);
  if (!visibility) {
    throw new UnauthorizedError(message);
  }

  if (
    checkPermission(
      [{ profile: permission.ADMIN }, { decisions: permission.ADMIN }],
      roles,
    )
  ) {
    return roles;
  }

  if (visibility.status === ProcessStatus.DRAFT) {
    throw new UnauthorizedError(message);
  }

  if (visibility.isClosed) {
    if (await isDecisionPublic({ profileId })) {
      return roles;
    }
  } else if (
    checkPermission({ decisions: permission.READ }, roles) ||
    (admitSignedInAccounts && (await isSignedInAccount(user)))
  ) {
    return roles;
  }

  if (
    orgFallbackPermissions &&
    (await hasInstanceOrgFallbackAccess({
      user,
      ownerProfileId: visibility.ownerProfileId,
      permissions: orgFallbackPermissions,
    }))
  ) {
    return roles;
  }

  if (
    (await isPhaseInvitee({ user, decisionProfileId: profileId })) ||
    (await isProposalMember({ user, decisionProfileId: profileId }))
  ) {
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
    columns: { profileId: true },
  });

  await Promise.all(
    instances.map((instance) => assertDecisionViewAccess({ user, instance })),
  );
};

const getDecisionVisibility = memoize(
  async (profileId: string) => {
    const [row] = await db
      .select({
        ownerProfileId: processInstances.ownerProfileId,
        status: processInstances.status,
        isClosed: sql<boolean>`coalesce(${processInstances.instanceData}->'config'->'isPrivate' = 'true'::jsonb, false)`,
      })
      .from(processInstances)
      .where(eq(processInstances.profileId, profileId))
      .limit(1);
    return row ?? null;
  },
  (profileId) => profileId,
);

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

/**
 * Whether the caller is a member of a proposal in the decision, as its
 * submitter or a co-author. Memoized per request.
 */
const isProposalMember = memoize(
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

    const [member] = await db
      .select({ id: profileUsers.id })
      .from(profileUsers)
      .innerJoin(proposals, eq(proposals.profileId, profileUsers.profileId))
      .innerJoin(
        processInstances,
        eq(processInstances.id, proposals.processInstanceId),
      )
      .where(
        and(
          eq(profileUsers.authUserId, accountUserId),
          eq(processInstances.profileId, decisionProfileId),
          isNull(proposals.deletedAt),
        ),
      )
      .limit(1);

    return member !== undefined;
  },
  ({ user, decisionProfileId }) =>
    `${decisionProfileId}:${resolveAccountUserId(user) ?? ''}`,
);
