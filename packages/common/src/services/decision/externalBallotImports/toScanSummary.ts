import type {
  ExternalBallotBatchSnapshot,
  ExternalBallotScan,
} from '@op/db/schema';

import { getEffectiveChoices } from './scanStatus';
import type { ExternalBallotScanSummary } from './schemas';

/** A scan row as a list shows it, with its batch's snapshot when it has one. */
export function toScanSummary({
  scan,
  snapshot,
  imageUrl,
}: {
  scan: ExternalBallotScan;
  snapshot: ExternalBallotBatchSnapshot | null;
  imageUrl: string | null;
}): ExternalBallotScanSummary {
  const choices = getEffectiveChoices({
    reading: scan.reading,
    review: scan.review,
    isRanked: snapshot?.isRanked ?? false,
  });
  const first = snapshot?.isRanked
    ? choices.find((choice) => choice.rank === 1)
    : choices[0];
  const firstProposal = snapshot?.proposals.find(
    (proposal) => proposal.id === first?.proposalId,
  );

  return {
    id: scan.id,
    importId: scan.importId,
    processInstanceId: scan.processInstanceId,
    batchId: scan.batchId,
    ballotNumber: scan.ballotNumber,
    pageIndex: scan.pageIndex,
    status: scan.status,
    asideReason: scan.asideReason,
    categoryName: snapshot?.categoryName ?? null,
    choices,
    firstChoice: firstProposal
      ? {
          proposalId: firstProposal.id,
          shortCode: firstProposal.shortCode,
          title: firstProposal.title,
        }
      : null,
    issues: scan.reading?.issues ?? [],
    imageUrl,
    voteSubmissionId: scan.voteSubmissionId,
    reviewedAt: scan.reviewedAt,
    createdAt: scan.createdAt,
    updatedAt: scan.updatedAt,
  };
}
