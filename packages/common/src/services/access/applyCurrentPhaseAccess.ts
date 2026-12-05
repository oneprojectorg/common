import { type NormalizedRole, checkPermission, permission } from 'access-zones';

/**
 * Id of the synthetic {@link NormalizedRole} that carries what a caller holds
 * on the current phase's profile. It is not an `access_roles.id` and never a
 * UUID.
 */
export const PHASE_PERMISSIONS_ROLE_ID = 'phase-permissions';
export const PHASE_PERMISSIONS_ROLE_NAME = 'Phase permissions';

/** An invite-only phase: only its invitees and the admins take part in it. */
export type InviteOnlyPhase = {
  phaseProfileId: string;
  /** The decisions bit the phase's action needs; 0 for a phase with no action. */
  actionBit: number;
};

/** What the current phase of a decision changes about one caller's access. */
export type CurrentPhaseAccess = InviteOnlyPhase & {
  /**
   * What the caller holds on the phase's profile directly. Undefined when the
   * caller is not an invitee of the phase.
   */
  inviteeRoles?: NormalizedRole[];
};

/**
 * Applies the current phase to the roles a caller holds on a decision.
 *
 * While the current phase is invite-only:
 * - an admin of the decision keeps every bit;
 * - an invitee who is a member of the decision also gets what they hold on
 *   the phase's profile. An invitee who has not accepted the decision invite
 *   is not a member and gets nothing;
 * - everyone else loses the bit of the phase's action, whatever granted it
 *   (a role, a direct permission, the public grant or an organization role).
 *
 * With no invite-only current phase the roles come back unchanged. A phase
 * that is not current grants and removes nothing.
 */
export const applyCurrentPhaseAccess = ({
  roles,
  phaseAccess,
  isMember,
}: {
  roles: NormalizedRole[];
  phaseAccess: CurrentPhaseAccess | undefined;
  /** The caller holds their own membership on the decision's profile. */
  isMember: boolean;
}): NormalizedRole[] => {
  if (!phaseAccess) {
    return roles;
  }

  if (
    checkPermission(
      [{ profile: permission.ADMIN }, { decisions: permission.ADMIN }],
      roles,
    )
  ) {
    return roles;
  }

  if (isMember && phaseAccess.inviteeRoles) {
    return [...roles, ...phaseAccess.inviteeRoles];
  }

  if (phaseAccess.actionBit === 0) {
    return roles;
  }

  return roles.map((role) => {
    const decisions = role.access.decisions;
    return decisions === undefined
      ? role
      : {
          ...role,
          access: {
            ...role.access,
            decisions: decisions & ~phaseAccess.actionBit,
          },
        };
  });
};
