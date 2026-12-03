import { db } from '@op/db/client';
import { ProposalReviewState } from '@op/db/schema';

/**
 * The listed proposal ids that have at least one submitted review in the
 * instance, read in bulk without the review data.
 */
export const listReviewedProposalIdsForExport = async ({
  processInstanceId,
  proposalIds,
}: {
  processInstanceId: string;
  proposalIds: string[];
}): Promise<Set<string>> => {
  const assignments = await db.query.proposalReviewAssignments.findMany({
    where: {
      processInstanceId,
      proposalId: { in: proposalIds },
      reviews: { state: ProposalReviewState.SUBMITTED },
    },
    columns: { proposalId: true },
  });

  return new Set(assignments.map(({ proposalId }) => proposalId));
};
