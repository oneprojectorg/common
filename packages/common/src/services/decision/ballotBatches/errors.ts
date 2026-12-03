import { ConflictError } from '../../../utils/error';
import type { BallotPrintBlocker } from './schemas';

const BALLOT_PRINT_BLOCKER_MESSAGES: Record<BallotPrintBlocker, string> = {
  not_voting_phase:
    'A ballot can be printed only while the decision is in a voting phase.',
  selection_unconfirmed:
    'The selection into this voting phase awaits approval. Confirm it before printing a ballot.',
  not_ranked:
    'The paper ballot is a ranked ballot, and this voting phase does not rank its votes.',
  rank_limit_missing:
    'This voting phase sets no limit on the votes of a member, so the ballot has no number of ranks. Set the limit in the phase rules.',
  no_proposals: 'This ballot has no proposals to print.',
};

/** The decision cannot print a ballot now; `blocker` says why. */
export class BallotPrintUnavailableError extends ConflictError {
  constructor(readonly blocker: BallotPrintBlocker) {
    super(BALLOT_PRINT_BLOCKER_MESSAGES[blocker]);
  }
}
