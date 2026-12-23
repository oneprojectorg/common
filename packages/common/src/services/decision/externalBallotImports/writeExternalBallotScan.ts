import { type DbClient, db, eq } from '@op/db/client';
import {
  type ExternalBallotScan,
  type NewExternalBallotScan,
  decisionExternalBallotScans,
} from '@op/db/schema';

import { NotFoundError } from '../../../utils/error';
import { ExternalBallotScanCountedError } from './errors';
import type { ExternalBallotScanState } from './schemas';

/**
 * Changes one scan that is not counted, under a lock on its row so a count
 * cannot take it in between. `change` reads the locked row and returns the
 * columns to set.
 */
export async function writeUncountedExternalBallotScan({
  scanId,
  change,
}: {
  scanId: string;
  change: (
    scan: ExternalBallotScan,
    tx: DbClient,
  ) => Promise<Partial<NewExternalBallotScan>> | Partial<NewExternalBallotScan>;
}): Promise<ExternalBallotScanState> {
  return db.transaction(async (tx) => {
    const scan = await lockExternalBallotScan({ tx, scanId });

    if (scan.status === 'counted') {
      throw new ExternalBallotScanCountedError();
    }

    const [updated] = await tx
      .update(decisionExternalBallotScans)
      .set(await change(scan, tx))
      .where(eq(decisionExternalBallotScans.id, scanId))
      .returning();

    return toScanState(updated ?? scan);
  });
}

/** Reads one scan under a row lock, inside the caller's transaction. */
export async function lockExternalBallotScan({
  tx,
  scanId,
}: {
  tx: DbClient;
  scanId: string;
}): Promise<ExternalBallotScan> {
  const [scan] = await tx
    .select()
    .from(decisionExternalBallotScans)
    .where(eq(decisionExternalBallotScans.id, scanId))
    .for('update');

  if (!scan) {
    throw new NotFoundError('External ballot scan', scanId);
  }

  return scan;
}

export function toScanState(scan: ExternalBallotScan): ExternalBallotScanState {
  return {
    id: scan.id,
    processInstanceId: scan.processInstanceId,
    status: scan.status,
    ballotNumber: scan.ballotNumber,
    batchId: scan.batchId,
    asideReason: scan.asideReason,
  };
}
