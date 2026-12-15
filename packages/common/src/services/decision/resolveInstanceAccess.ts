import { db, eq } from '@op/db/client';
import { organizations } from '@op/db/schema';
import { checkPermission, collapseRoles, permission } from 'access-zones';
import type { RoleOrGrant } from 'access-zones';

import { type AccessUser, getOrgAccessUser } from '../access';
import type { DecisionRolePermissions } from './permissions';
import { fromDecisionBitField } from './permissions';

const PROFILE_ADMIN_ACCESS = {
  delete: true,
  update: true,
  read: true,
  create: true,
  admin: true,
  inviteMembers: true,
} satisfies Partial<DecisionRolePermissions>;

const getRolesDecisionBits = (roles: RoleOrGrant[]): number =>
  collapseRoles(roles)['decisions'] ?? 0;

/**
 * The user's decision capabilities on an instance, given the profile roles
 * `assertInstanceProfileAccess` or `assertDecisionViewAccess` returned for it.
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
    const access = fromDecisionBitField(getRolesDecisionBits(profileRoles));
    // Profile admins manage the decision, but take the actions of a phase only
    // when their role or the phase gives them.
    if (checkPermission({ profile: permission.ADMIN }, profileRoles)) {
      return { ...access, ...PROFILE_ADMIN_ACCESS };
    }
    return access;
  }

  // Fall back to org-level roles
  if (instance.ownerProfileId) {
    const [org] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.profileId, instance.ownerProfileId));

    if (org?.id) {
      const orgUser = await getOrgAccessUser({ user, organizationId: org.id });
      if (orgUser) {
        return fromDecisionBitField(getRolesDecisionBits(orgUser.roles));
      }
    }
  }

  // A phase invitee who is not a member views the decision with no grant.
  return fromDecisionBitField(0);
};
