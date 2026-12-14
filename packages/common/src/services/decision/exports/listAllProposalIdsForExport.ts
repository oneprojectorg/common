import { EXPORT_MAX_ROWS } from '@op/core/decisions';
import { db, desc, sql } from '@op/db/client';
import { proposals } from '@op/db/schema';

import { getAllProposalsFilter } from '../getAllProposalsFilter';

/**
 * Ids of the "All proposals" tab's set as an admin sees it, newest first and
 * capped at {@link EXPORT_MAX_ROWS}. `total` is the size of the whole set, so
 * the caller can tell when the cap cut it.
 */
export const listAllProposalIdsForExport = async ({
  processInstanceId,
}: {
  processInstanceId: string;
}): Promise<{ proposalIds: string[]; total: number }> => {
  // The window count runs before LIMIT, so it counts every matching row.
  const rows = await db
    .select({
      id: proposals.id,
      total: sql<number>`count(*) over()`.mapWith(Number),
    })
    .from(proposals)
    .where(
      getAllProposalsFilter({ proposalsTable: proposals, processInstanceId }),
    )
    .orderBy(desc(proposals.createdAt), desc(proposals.id))
    .limit(EXPORT_MAX_ROWS);

  return {
    proposalIds: rows.map((row) => row.id),
    total: rows[0]?.total ?? 0,
  };
};
