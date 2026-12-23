import { CommonError, ConflictError } from '../../../utils/error';
import type { ExternalBallotCountRefusal } from './schemas';

/** A counted scan is a vote; it cannot be reviewed, set aside, restored or removed. */
export class ExternalBallotScanCountedError extends ConflictError {
  constructor() {
    super('This ballot is counted. A counted ballot cannot be changed.');
  }
}

/** Why one scan of a count was refused; caught per scan, never sent as is. */
export class ExternalBallotCountRefusedError extends CommonError {
  constructor(readonly reason: ExternalBallotCountRefusal) {
    super(`The ballot was not counted: ${reason}`);
  }
}
