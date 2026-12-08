import { ConflictError } from '../../../utils/error';
import type { ExternalBallotBlocker } from './schemas';

const EXTERNAL_BALLOT_BLOCKER_MESSAGES: Record<ExternalBallotBlocker, string> =
  {
    not_voting_phase:
      'An external ballot can be issued only while the decision is in a voting phase.',
    not_enabled:
      'This voting phase does not allow external ballots. Turn them on in the phase rules.',
    selection_unconfirmed:
      'The selection into this voting phase awaits approval. Confirm it before issuing an external ballot.',
    rank_limit_missing:
      'This voting phase sets no limit on the votes of a member, so the ballot has no number of ranks. Set the limit in the phase rules.',
    no_proposals: 'This ballot has no proposals to issue.',
  };

/** The decision cannot issue an external ballot now; `blocker` says why. */
export class ExternalBallotUnavailableError extends ConflictError {
  constructor(readonly blocker: ExternalBallotBlocker) {
    super(EXTERNAL_BALLOT_BLOCKER_MESSAGES[blocker]);
  }
}
