import { and, db, eq, inArray, isNull } from '@op/db/client';
import { ProposalRelationshipType, proposalRelationships } from '@op/db/schema';

/**
 * The live `merged` and `developed` edges into `targetProposalId`, in the order
 * they were written. That order lives on the edge rather than on `proposals`,
 * so every caller that wants it has to read it from here.
 *
 * Direct edges only: ideas merged into a source show on that source's page.
 * The source rows still need the caller's own visibility filter before
 * anything derived from them is surfaced.
 */
export async function getContributingSourceEdges({
  targetProposalId,
}: {
  targetProposalId: string;
}): Promise<
  Array<{
    sourceProposalId: string;
    relationshipType: ProposalRelationshipType;
  }>
> {
  return db
    .select({
      sourceProposalId: proposalRelationships.sourceProposalId,
      relationshipType: proposalRelationships.relationshipType,
    })
    .from(proposalRelationships)
    .where(
      and(
        eq(proposalRelationships.targetProposalId, targetProposalId),
        inArray(proposalRelationships.relationshipType, [
          ProposalRelationshipType.MERGED,
          ProposalRelationshipType.DEVELOPED,
        ]),
        isNull(proposalRelationships.deletedAt),
      ),
    )
    .orderBy(proposalRelationships.createdAt, proposalRelationships.id);
}
