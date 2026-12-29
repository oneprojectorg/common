import { and, db, eq, inArray } from '@op/db/client';
import { decisionExternalBallotScans } from '@op/db/schema';
import { logger } from '@op/logging';

import { NotFoundError } from '../../../utils/error';
import type { ExternalBallotScanState } from './schemas';
import { toScanState } from './writeExternalBallotScan';

/**
 * Marks a scan the reader could not read after its retries. Only a scan that
 * is still waiting for its reading turns `failed`; one already read, counted
 * or set aside keeps its state. The admin can still review it by hand.
 *
 * For the reading workflow: it checks no access, so no router may call it.
 * The caller broadcasts `Channels.decisionExternalBallotScans` after it.
 */
export async function markExternalBallotScanFailed({
  scanId,
  errorCode,
}: {
  scanId: string;
  /** The error class, for the log; the scan has no column for it. */
  errorCode: string;
}): Promise<ExternalBallotScanState> {
  const [updated] = await db
    .update(decisionExternalBallotScans)
    .set({ status: 'failed' })
    .where(
      and(
        eq(decisionExternalBallotScans.id, scanId),
        inArray(decisionExternalBallotScans.status, [
          'pending',
          'reading',
          'failed',
        ]),
      ),
    )
    .returning();

  if (updated) {
    logger.warn('External ballot scan could not be read', {
      scanId,
      errorCode,
    });

    return toScanState(updated);
  }

  const scan = await db.query.decisionExternalBallotScans.findFirst({
    where: { id: scanId },
  });

  if (!scan) {
    throw new NotFoundError('External ballot scan', scanId);
  }

  return toScanState(scan);
}
