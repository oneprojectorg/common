import {
  type SQL,
  and,
  countDistinct,
  db,
  eq,
  inArray,
  isNotNull,
} from '@op/db/client';
import { proposalCategories, proposals } from '@op/db/schema';

import { getBallotProposalFilter } from './getBallotProposalFilter';
import type { PhaseScopedInstance } from './getProposalsForPhase';

/**
 * How many ballot proposals each category holds, in one query. A category
 * with none is absent from the map.
 */
export async function countBallotProposalsByCategory({
  instance,
  taxonomyTermIds,
}: {
  instance: PhaseScopedInstance;
  taxonomyTermIds: string[];
}): Promise<Map<string, number>> {
  if (taxonomyTermIds.length === 0) {
    return new Map();
  }

  const filter = await getBallotProposalFilter({ instance });

  if (filter.isEmpty) {
    return new Map();
  }

  return countProposalsByCategory(
    and(
      filter.where(proposals),
      isNotNull(proposals.shortCode),
      inArray(proposalCategories.taxonomyTermId, taxonomyTermIds),
    ),
  );
}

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
