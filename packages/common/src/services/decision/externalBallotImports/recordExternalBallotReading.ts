import { db, eq } from '@op/db/client';
import { decisionExternalBallotScans } from '@op/db/schema';
import {
  type ExternalBallotReading,
  externalBallotReadingSchema,
} from '@op/types/externalBallotScan';

import { TERMINAL_EXTERNAL_BALLOT_SCAN_STATUSES } from './constants';
import { resolveExternalBallotScanState } from './resolveScanState';
import type { ExternalBallotScanState } from './schemas';
import { lockExternalBallotScan, toScanState } from './writeExternalBallotScan';

const isTerminal = (status: string) =>
  TERMINAL_EXTERNAL_BALLOT_SCAN_STATUSES.some(
    (terminal) => terminal === status,
  );

/**
 * Stores what the reader found on one scan and derives its status: `ready`,
 * `needs_review` or `duplicate`. Never counts. Safe to repeat; a scan the
 * admin has counted, set aside or removed keeps its state.
 *
 * For the reading workflow: it checks no access, so no router may call it.
 * The caller broadcasts `Channels.decisionExternalBallotScans` after it.
 */
export async function recordExternalBallotReading({
  scanId,
  reading,
  ballotNumber,
  batchId,
  rectifiedStoragePath,
}: {
  scanId: string;
  reading: ExternalBallotReading;
  /** The sheet number read, or null when a digit could not be read. */
  ballotNumber: number | null;
  /** The batch the caller matched the number to, or null. */
  batchId: string | null;
  /** The straightened image, once stored. */
  rectifiedStoragePath: string | null;
}): Promise<ExternalBallotScanState> {
  const parsedReading = externalBallotReadingSchema.parse(reading);

  return db.transaction(async (tx) => {
    const scan = await lockExternalBallotScan({ tx, scanId });

    if (isTerminal(scan.status)) {
      return toScanState(scan);
    }

    const state = await resolveExternalBallotScanState({
      scan: { ...scan, reading: parsedReading },
      readNumber: ballotNumber,
      batchId,
      db: tx,
    });
    const [updated] = await tx
      .update(decisionExternalBallotScans)
      .set({ reading: parsedReading, rectifiedStoragePath, ...state })
      .where(eq(decisionExternalBallotScans.id, scanId))
      .returning();

    return toScanState(updated ?? scan);
  });
}
