import { db } from '@op/db/client';
import { ProposalRelationshipType } from '@op/db/schema';

interface DevelopedProposalSource {
  id: string;
  profileId: string;
}

/**
 * The sources of each developed proposal, keyed by developed proposal id,
 * oldest edge first. A deleted or taken-down source is left out. A proposal
 * without sources has no key.
 *
 * A trusted bulk read with no access check, for an admin-only caller such as
 * the export job; `getDevelopedProposalsBySource` filters by readability.
 */
export async function getSourcesByDevelopedProposal({
  processInstanceId,
  developedProposalIds,
}: {
  processInstanceId: string;
  developedProposalIds: string[];
}): Promise<Map<string, DevelopedProposalSource[]>> {
  const edges = await db.query.proposalRelationships.findMany({
    where: {
      processInstanceId,
      targetProposalId: { in: developedProposalIds },
      relationshipType: ProposalRelationshipType.DEVELOPED,
      deletedAt: { isNull: true },
      sourceProposal: {
        deletedAt: { isNull: true },
        moderationDetachedAt: { isNull: true },
      },
    },
    columns: { targetProposalId: true },
    with: {
      sourceProposal: {
        columns: { id: true, profileId: true },
      },
    },
    orderBy: { targetProposalId: 'asc', createdAt: 'asc', id: 'asc' },
  });

  const byDevelopedProposal = new Map<string, DevelopedProposalSource[]>();
  for (const { targetProposalId, sourceProposal } of edges) {
    const sources = byDevelopedProposal.get(targetProposalId) ?? [];
    sources.push(sourceProposal);
    byDevelopedProposal.set(targetProposalId, sources);
  }

  return byDevelopedProposal;
}
