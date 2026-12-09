import { permission } from 'access-zones';

import type { ProfileUserPermissions } from '../../access/schemas/profileUserPermissions';
import { decisionPermission } from '../permissions';
import type { PhaseRules } from '../schemas/types';
import {
  isDevelopPhase,
  isReviewPhase,
  isSubmitPhase,
  isVotingPhase,
} from './phaseSettings';

/** Read, plus every action the rules of the phase turn on. */
export const getPhaseInviteePermissions = (phase: {
  rules?: PhaseRules;
}): ProfileUserPermissions => ({
  decisions:
    permission.READ |
    (isReviewPhase(phase) ? decisionPermission.REVIEW : 0) |
    (isSubmitPhase(phase) ? decisionPermission.SUBMIT_PROPOSALS : 0) |
    (isDevelopPhase(phase) ? decisionPermission.DEVELOP_PROPOSALS : 0) |
    (isVotingPhase(phase) ? decisionPermission.VOTE : 0),
});

/** The actions of a phase: who holds one on the decision takes part in it. */
export const getPhaseActionBits = (phase: { rules?: PhaseRules }): number =>
  (getPhaseInviteePermissions(phase).decisions ?? 0) & ~permission.READ;

/** The decisions bits a phase that is not invite-only gives every member of its decision. */
export const getOpenPhasePermission = (rules?: PhaseRules | null): number =>
  getPhaseInviteePermissions({ rules: rules ?? undefined }).decisions ?? 0;

/** A phase is invite-only unless the flag is set to false. */
export const isInviteOnlyPhase = (phase: {
  inviteOnly?: boolean | null;
}): boolean => phase.inviteOnly !== false;
