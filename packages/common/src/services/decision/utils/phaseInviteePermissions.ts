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

/**
 * What a phase invitee holds on the phase's profile: read, plus the one
 * action the phase is for. The kind is never stored, so it is read from the
 * rules in the order the process admin names a phase (review, collect,
 * develop, vote). A phase with no action, such as results, grants read only.
 */
export const getPhaseInviteePermissions = (phase: {
  rules?: PhaseRules;
}): ProfileUserPermissions => ({
  decisions: permission.READ | getPhaseActionBit(phase),
});

/** The decisions bit the action of a phase needs; 0 for a phase with no action. */
export const getPhaseActionBit = (phase: { rules?: PhaseRules }): number => {
  if (isReviewPhase(phase)) {
    return decisionPermission.REVIEW;
  }
  if (isSubmitPhase(phase)) {
    return decisionPermission.SUBMIT_PROPOSALS;
  }
  if (isDevelopPhase(phase)) {
    return decisionPermission.DEVELOP_PROPOSALS;
  }
  if (isVotingPhase(phase)) {
    return decisionPermission.VOTE;
  }
  return 0;
};
