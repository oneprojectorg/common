import { db } from '@op/db/client';
import { ProposalReviewState } from '@op/db/schema';

import { EXPORT_REVIEW_QUERY_CHUNK_SIZE } from './constants';

/**
 * The listed proposal ids that have at least one submitted review in the
 * instance, read in bulk without the review data.
 */
export const listReviewedProposalIdsForExport = async ({
  processInstanceId,
  proposalIds,
}: {
  processInstanceId: string;
  proposalIds: readonly string[];
}): Promise<Set<string>> => {
  const reviewedProposalIds = new Set<string>();

  for (
    let start = 0;
    start < proposalIds.length;
    start += EXPORT_REVIEW_QUERY_CHUNK_SIZE
  ) {
    const assignments = await db.query.proposalReviewAssignments.findMany({
      where: {
        processInstanceId,
        proposalId: {
          in: proposalIds.slice(start, start + EXPORT_REVIEW_QUERY_CHUNK_SIZE),
        },
        reviews: { state: ProposalReviewState.SUBMITTED },
      },
      columns: { proposalId: true },
    });

    for (const { proposalId } of assignments) {
      reviewedProposalIds.add(proposalId);
    }
  }

  return reviewedProposalIds;
};
