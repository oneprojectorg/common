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
 * What a phase invitee holds on the phase's profile: read, plus every action
 * the rules of the phase turn on. A phase that both collects and reviews
 * grants both. A phase with no action, such as results, grants read only.
 */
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
