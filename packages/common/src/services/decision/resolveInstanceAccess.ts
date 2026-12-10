import { db, eq } from '@op/db/client';
import { organizations } from '@op/db/schema';
import { checkPermission, collapseRoles, permission } from 'access-zones';
import type { RoleOrGrant } from 'access-zones';

import { UnauthorizedError } from '../../utils';
import {
  type AccessUser,
  getOrgAccessUser,
  holdsOwnProfileGrant,
  resolveAccountUserId,
} from '../access';
import type { DecisionRolePermissions } from './permissions';
import { fromDecisionBitField } from './permissions';

const ALL_TRUE_ACCESS: DecisionRolePermissions = {
  delete: true,
  update: true,
  read: true,
  create: true,
  admin: true,
  inviteMembers: true,
  review: true,
  submitProposals: true,
  vote: true,
  developProposals: true,
};

const getRolesDecisionBits = (roles: RoleOrGrant[]): number =>
  collapseRoles(roles)['decisions'] ?? 0;

/**
 * The user's decision capabilities on an instance, given the profile roles
 * `assertInstanceProfileAccess` returned for it. Org roles count when the user
 * has no profile role, and, when the public grant is their only one, if they
 * make the user an admin of the decision.
 */
export const resolveInstanceAccess = async ({
  user,
  instance,
  profileRoles,
}: {
  user: AccessUser | undefined;
  instance: { profileId: string; ownerProfileId: string | null };
  profileRoles: RoleOrGrant[];
}): Promise<DecisionRolePermissions> => {
  if (profileRoles.length > 0) {
    // Profile admins bypass decision-zone role checks — they have full access
    if (checkPermission({ profile: permission.ADMIN }, profileRoles)) {
      return ALL_TRUE_ACCESS;
    }
    const profileBits = getRolesDecisionBits(profileRoles);
    if (
      !resolveAccountUserId(user) ||
      (await holdsOwnProfileGrant({ user, profileId: instance.profileId }))
    ) {
      return fromDecisionBitField(profileBits);
    }

    const orgRoles = await getOwnerOrgRoles({ user, instance });
    if (
      orgRoles &&
      checkPermission({ decisions: permission.ADMIN }, orgRoles)
    ) {
      return fromDecisionBitField(profileBits | getRolesDecisionBits(orgRoles));
    }
    return fromDecisionBitField(profileBits);
  }

  // Fall back to org-level roles
  const orgRoles = await getOwnerOrgRoles({ user, instance });
  if (orgRoles) {
    return fromDecisionBitField(getRolesDecisionBits(orgRoles));
  }

  // This should be unreachable: assertInstanceProfileAccess guarantees the user
  // has either a profile or org role before resolveInstanceAccess is called.
  throw new UnauthorizedError("You don't have access to do this");
};

const getOwnerOrgRoles = async ({
  user,
  instance,
}: {
  user: AccessUser | undefined;
  instance: { ownerProfileId: string | null };
}): Promise<RoleOrGrant[] | undefined> => {
  if (!instance.ownerProfileId) {
    return undefined;
  }

  const [org] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.profileId, instance.ownerProfileId));

  if (!org?.id) {
    return undefined;
  }

  const orgUser = await getOrgAccessUser({ user, organizationId: org.id });
  return orgUser?.roles;
};
