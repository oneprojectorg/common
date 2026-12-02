import { db } from '@op/db/client';
import { ProposalRelationshipType } from '@op/db/schema';

import { EXPORT_RELATIONSHIP_QUERY_CHUNK_SIZE } from './constants';

export interface DevelopedProposalSource {
  id: string;
  profileId: string;
  shortCode: number | null;
}

/**
 * The sources of each listed developed proposal, read in bulk from the live
 * `developed` edges of the instance, oldest edge first. A proposal without
 * sources has no key.
 */
export const listDevelopedProposalSourcesForExport = async ({
  processInstanceId,
  proposalIds,
}: {
  processInstanceId: string;
  proposalIds: readonly string[];
}): Promise<Map<string, DevelopedProposalSource[]>> => {
  const sourcesByProposalId = new Map<string, DevelopedProposalSource[]>();

  for (
    let start = 0;
    start < proposalIds.length;
    start += EXPORT_RELATIONSHIP_QUERY_CHUNK_SIZE
  ) {
    const edges = await db.query.proposalRelationships.findMany({
      where: {
        processInstanceId,
        relationshipType: ProposalRelationshipType.DEVELOPED,
        deletedAt: { isNull: true },
        targetProposalId: {
          in: proposalIds.slice(
            start,
            start + EXPORT_RELATIONSHIP_QUERY_CHUNK_SIZE,
          ),
        },
      },
      columns: { targetProposalId: true },
      with: {
        sourceProposal: {
          columns: { id: true, profileId: true, shortCode: true },
        },
      },
      orderBy: { targetProposalId: 'asc', createdAt: 'asc', id: 'asc' },
    });

    for (const { targetProposalId, sourceProposal } of edges) {
      const sources = sourcesByProposalId.get(targetProposalId) ?? [];
      sources.push(sourceProposal);
      sourcesByProposalId.set(targetProposalId, sources);
    }
  }

  return sourcesByProposalId;
};
