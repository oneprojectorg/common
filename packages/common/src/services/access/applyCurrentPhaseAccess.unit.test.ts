import { type NormalizedRole, collapseRoles, permission } from 'access-zones';
import { describe, expect, it } from 'vitest';

import { decisionPermission } from '../decision/permissions';
import {
  type CurrentPhaseAccess,
  PHASE_PERMISSIONS_ROLE_ID,
  PHASE_PERMISSIONS_ROLE_NAME,
  applyCurrentPhaseAccess,
} from './applyCurrentPhaseAccess';

const role = (access: Record<string, number>): NormalizedRole => ({
  id: 'role-1',
  name: 'Role',
  access,
});

const MEMBER = role({
  profile: permission.READ,
  decisions:
    permission.READ |
    decisionPermission.SUBMIT_PROPOSALS |
    decisionPermission.VOTE,
});

const INVITEE_ROLE: NormalizedRole = {
  id: PHASE_PERMISSIONS_ROLE_ID,
  name: PHASE_PERMISSIONS_ROLE_NAME,
  access: { decisions: permission.READ | decisionPermission.VOTE },
};

const votingPhase = (inviteeRoles?: NormalizedRole[]): CurrentPhaseAccess => ({
  phaseProfileId: 'phase-profile',
  actionBit: decisionPermission.VOTE,
  inviteeRoles,
});

const decisionBits = (roles: NormalizedRole[]) =>
  collapseRoles(roles)['decisions'] ?? 0;

describe('applyCurrentPhaseAccess', () => {
  it('returns the roles unchanged when the current phase is not invite-only', () => {
    const roles = [MEMBER];

    expect(
      applyCurrentPhaseAccess({
        roles,
        phaseAccess: undefined,
        isMember: true,
      }),
    ).toBe(roles);
  });

  it('removes only the action of the phase from a member who is not invited', () => {
    const roles = applyCurrentPhaseAccess({
      roles: [MEMBER],
      phaseAccess: votingPhase(),
      isMember: true,
    });

    expect(decisionBits(roles)).toBe(
      permission.READ | decisionPermission.SUBMIT_PROPOSALS,
    );
    expect(collapseRoles(roles)['profile']).toBe(permission.READ);
  });

  it('adds what an invitee holds on the phase to their roles on the decision', () => {
    const roles = applyCurrentPhaseAccess({
      roles: [role({ profile: permission.READ, decisions: permission.READ })],
      phaseAccess: votingPhase([INVITEE_ROLE]),
      isMember: true,
    });

    expect(decisionBits(roles)).toBe(permission.READ | decisionPermission.VOTE);
  });

  it('grants an invitee nothing until they are a member of the decision', () => {
    expect(
      applyCurrentPhaseAccess({
        roles: [],
        phaseAccess: votingPhase([INVITEE_ROLE]),
        isMember: false,
      }),
    ).toEqual([]);
  });

  it('removes the action from the public grant an invitee reaches before they join', () => {
    const roles = applyCurrentPhaseAccess({
      roles: [MEMBER],
      phaseAccess: votingPhase([INVITEE_ROLE]),
      isMember: false,
    });

    expect(decisionBits(roles) & decisionPermission.VOTE).toBe(0);
  });

  it.each([
    ['decisions', { decisions: permission.ADMIN | decisionPermission.VOTE }],
    [
      'profile',
      { profile: permission.ADMIN, decisions: decisionPermission.VOTE },
    ],
  ])('keeps every bit of an admin of the %s zone', (_zone, access) => {
    const roles = [role(access)];

    expect(
      applyCurrentPhaseAccess({
        roles,
        phaseAccess: votingPhase(),
        isMember: true,
      }),
    ).toBe(roles);
  });

  it('removes nothing in a phase that has no action', () => {
    const roles = [MEMBER];

    expect(
      applyCurrentPhaseAccess({
        roles,
        phaseAccess: { phaseProfileId: 'phase-profile', actionBit: 0 },
        isMember: true,
      }),
    ).toBe(roles);
  });
});
