import { ConflictError } from '../../../utils/error';
import type { ExternalBallotBlocker } from './schemas';

const EXTERNAL_BALLOT_BLOCKER_MESSAGES: Record<ExternalBallotBlocker, string> =
  {
    not_published:
      'An external ballot can be issued only while the decision is published.',
    not_enabled:
      'The current phase does not allow external ballots. Turn them on in the phase rules.',
    selection_unconfirmed:
      'The selection into the current phase is not confirmed. Confirm or publish it before issuing an external ballot.',
    no_proposals: 'This ballot has no proposals to issue.',
  };

/** The decision cannot issue an external ballot now; `blocker` says why. */
export class ExternalBallotUnavailableError extends ConflictError {
  constructor(readonly blocker: ExternalBallotBlocker) {
    super(EXTERNAL_BALLOT_BLOCKER_MESSAGES[blocker]);
  }
}
