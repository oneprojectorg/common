import type {
  ExternalBallotBatchSnapshot,
  ExternalBallotReading,
  ExternalBallotReview,
} from '@op/db/schema';

import { validateVoteSelection } from '../schemaValidators';
import type { ExternalBallotChoice } from './schemas';

/** The statuses the reading and the review decide; the admin sets the others. */
export type DerivedExternalBallotScanStatus =
  | 'ready'
  | 'needs_review'
  | 'duplicate';

/** What the status needs of the batch that printed the sheet. */
interface ScanBatch {
  taxonomyTermId: string | null;
  snapshot: ExternalBallotBatchSnapshot;
}

/**
 * The choices the scan stands for: the admin's when the review sets them,
 * otherwise every filled circle the reader found.
 */
export function getEffectiveChoices({
  reading,
  review,
  isRanked,
}: {
  reading: ExternalBallotReading | null;
  review: ExternalBallotReview | null;
  isRanked: boolean;
}): ExternalBallotChoice[] {
  if (review?.choices) {
    return review.choices;
  }

  return (reading?.marks ?? [])
    .filter((mark) => mark.state === 'filled')
    .map((mark) => ({
      proposalId: mark.proposalId,
      rank: isRanked ? mark.rankIndex + 1 : null,
    }));
}

/**
 * The choices as a ballot: proposal ids in rank order, and what is wrong with
 * them against the batch. The selection rules are the ones web voting checks;
 * only the rank columns, which a web ballot cannot get wrong, are checked here.
 */
export function getBallotSelection({
  choices,
  snapshot,
}: {
  choices: ExternalBallotChoice[];
  snapshot: ExternalBallotBatchSnapshot;
}): { selectedProposalIds: string[]; problems: string[] } {
  const problems: string[] = [];
  let ordered = choices;

  if (snapshot.isRanked) {
    const ranks = choices.map((choice) => choice.rank);

    if (
      ranks.some((rank) => rank === null || rank > snapshot.rankCount) ||
      new Set(ranks).size !== ranks.length
    ) {
      problems.push('A rank is missing, out of range or used twice');
    }

    // A skipped rank closes up, as on the web, where ranks are 1..n.
    ordered = [...choices].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  }

  const selectedProposalIds = ordered.map((choice) => choice.proposalId);
  const selection = validateVoteSelection(
    selectedProposalIds,
    snapshot.rankCount,
    snapshot.proposals.map((proposal) => proposal.id),
  );

  return {
    selectedProposalIds,
    problems: [...problems, ...selection.errors],
  };
}

/**
 * Derives a scan's status from what was read and what the admin corrected:
 *
 * 1. `duplicate` when another scan of the decision with the same number is counted.
 * 2. `needs_review` when the number is unknown or in no batch, when the review
 *    names a category other than the batch's, or when the choices break the
 *    ballot (blank, too many, an unknown proposal, a rank used twice).
 * 3. Unless the review sets the choices, also `needs_review` when nothing was
 *    read, the reader reported an issue, a circle is ambiguous, or the QR
 *    code links to another decision.
 * 4. Otherwise `ready`.
 */
export function deriveExternalBallotScanStatus({
  reading,
  review,
  ballotNumber,
  batch,
  isNumberCounted,
}: {
  reading: ExternalBallotReading | null;
  review: ExternalBallotReview | null;
  ballotNumber: number | null;
  batch: ScanBatch | null;
  /** Whether another scan of the decision with `ballotNumber` is counted. */
  isNumberCounted: boolean;
}): DerivedExternalBallotScanStatus {
  if (ballotNumber !== null && isNumberCounted) {
    return 'duplicate';
  }

  if (ballotNumber === null || !batch) {
    return 'needs_review';
  }

  if (
    review?.taxonomyTermId !== undefined &&
    review.taxonomyTermId !== batch.taxonomyTermId
  ) {
    return 'needs_review';
  }

  if (!review?.choices) {
    const isReadCleanly =
      reading !== null &&
      reading.issues.length === 0 &&
      reading.qr.matchesDecision !== false &&
      reading.marks.every((mark) => mark.state !== 'ambiguous');

    if (!isReadCleanly) {
      return 'needs_review';
    }
  }

  const { problems } = getBallotSelection({
    choices: getEffectiveChoices({
      reading,
      review,
      isRanked: batch.snapshot.isRanked,
    }),
    snapshot: batch.snapshot,
  });

  return problems.length > 0 ? 'needs_review' : 'ready';
}
