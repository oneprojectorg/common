import { and, count, db, eq } from '@op/db/client';
import {
  type ExternalBallotScanStatus,
  decisionExternalBallotScans,
} from '@op/db/schema';

import { assertExternalBallotBatchAccess } from '../externalBallotBatches/externalBallotBatchAuth';
import type { ExternalBallotScanCounts } from './schemas';

/** How many of the decision's scans, or of one import's, are in each status. */
export async function getExternalBallotScanCounts({
  authUserId,
  processInstanceId,
  importId,
}: {
  authUserId: string;
  processInstanceId: string;
  importId?: string;
}): Promise<ExternalBallotScanCounts> {
  await assertExternalBallotBatchAccess({ authUserId, processInstanceId });

  const scans = decisionExternalBallotScans;
  const rows = await db
    .select({ status: scans.status, count: count() })
    .from(scans)
    .where(
      and(
        eq(scans.processInstanceId, processInstanceId),
        importId ? eq(scans.importId, importId) : undefined,
      ),
    )
    .groupBy(scans.status);

  const byStatus: Record<ExternalBallotScanStatus, number> = {
    pending: 0,
    reading: 0,
    ready: 0,
    needs_review: 0,
    duplicate: 0,
    not_counted: 0,
    counted: 0,
    removed: 0,
    failed: 0,
  };
  let total = 0;

  for (const row of rows) {
    byStatus[row.status] = row.count;
    total += row.count;
  }

  return { total, byStatus };
}
