import { and, inArray, isNotNull } from '@op/db/client';
import { proposalCategories, proposals } from '@op/db/schema';

import { countProposalsByCategory } from './countProposalsByCategory';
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
