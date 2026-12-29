import { type DbClient, db as defaultDb } from '@op/db/client';
import type {
  ExternalBallotReading,
  ExternalBallotReview,
} from '@op/db/schema';

import {
  type DerivedExternalBallotScanStatus,
  deriveExternalBallotScanStatus,
} from './scanStatus';

/**
 * The batch of the decision that printed `ballotNumber`. A `batchId` narrows
 * the match to that batch; null or absent matches by the number alone.
 */
export async function findExternalBallotBatch({
  processInstanceId,
  ballotNumber,
  batchId,
  db = defaultDb,
}: {
  processInstanceId: string;
  ballotNumber: number | null;
  batchId?: string | null;
  db?: DbClient;
}) {
  if (ballotNumber === null) {
    return null;
  }

  const batch = await db.query.decisionExternalBallotBatches.findFirst({
    where: {
      processInstanceId,
      firstBallotNumber: { lte: ballotNumber },
      lastBallotNumber: { gte: ballotNumber },
      ...(batchId && { id: batchId }),
    },
  });

  return batch ?? null;
}

/** The counted scan of the decision with `ballotNumber`, other than `scanId`. */
export async function findCountedCopy({
  processInstanceId,
  ballotNumber,
  scanId,
  db = defaultDb,
}: {
  processInstanceId: string;
  ballotNumber: number | null;
  scanId: string;
  db?: DbClient;
}) {
  if (ballotNumber === null) {
    return null;
  }

  const counted = await db.query.decisionExternalBallotScans.findFirst({
    where: {
      processInstanceId,
      ballotNumber,
      status: 'counted',
      id: { ne: scanId },
    },
    columns: { id: true },
    with: { voteSubmission: { columns: { createdAt: true } } },
  });

  return counted ?? null;
}

/**
 * The number, batch and status a scan takes from its reading and review, read
 * from the database. `batchId` is the batch the caller matched, when it did.
 */
export async function resolveExternalBallotScanState({
  scan,
  readNumber,
  batchId,
  db = defaultDb,
}: {
  scan: {
    id: string;
    processInstanceId: string;
    reading: ExternalBallotReading | null;
    review: ExternalBallotReview | null;
  };
  /** The number the reader found; the review's number wins over it. */
  readNumber: number | null;
  batchId?: string | null;
  db?: DbClient;
}): Promise<{
  ballotNumber: number | null;
  batchId: string | null;
  status: DerivedExternalBallotScanStatus;
}> {
  const ballotNumber = scan.review?.sheetNumber ?? readNumber;
  // A corrected number names its own batch; the caller's match was for the read one.
  const [batch, countedCopy] = await Promise.all([
    findExternalBallotBatch({
      processInstanceId: scan.processInstanceId,
      ballotNumber,
      batchId: scan.review?.sheetNumber === undefined ? batchId : null,
      db,
    }),
    findCountedCopy({
      processInstanceId: scan.processInstanceId,
      ballotNumber,
      scanId: scan.id,
      db,
    }),
  ]);

  return {
    ballotNumber,
    batchId: batch?.id ?? null,
    status: deriveExternalBallotScanStatus({
      reading: scan.reading,
      review: scan.review,
      ballotNumber,
      batch,
      isNumberCounted: countedCopy !== null,
    }),
  };
}
