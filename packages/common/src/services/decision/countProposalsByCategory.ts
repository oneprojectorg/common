import { type SQL, countDistinct, db, eq } from '@op/db/client';
import { proposalCategories, proposals } from '@op/db/schema';

/**
 * How many proposals matching `where` each category holds. A category with
 * none is absent from the map.
 */
export async function countProposalsByCategory(
  where: SQL | undefined,
): Promise<Map<string, number>> {
  // db.select: GROUP BY over a join, which db.query cannot express.
  const rows = await db
    .select({
      taxonomyTermId: proposalCategories.taxonomyTermId,
      total: countDistinct(proposals.id),
    })
    .from(proposals)
    .innerJoin(
      proposalCategories,
      eq(proposalCategories.proposalId, proposals.id),
    )
    .where(where)
    .groupBy(proposalCategories.taxonomyTermId);

  return new Map(rows.map((row) => [row.taxonomyTermId, row.total]));
}
