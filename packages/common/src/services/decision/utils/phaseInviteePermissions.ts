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
