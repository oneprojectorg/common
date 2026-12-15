import { and, db, eq, inArray, isNull } from '@op/db/client';
import { ProposalRelationshipType, proposalRelationships } from '@op/db/schema';

/** Direct edges only: ideas merged into a source are not included. */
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
