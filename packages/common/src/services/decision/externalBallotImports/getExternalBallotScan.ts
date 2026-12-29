import { db } from '@op/db/client';

import { assertExternalBallotScanAccess } from './externalBallotScanAuth';
import { findCountedCopy } from './resolveScanState';
import type { ExternalBallotScanDetail } from './schemas';
import { signExternalBallotScanUrls } from './storage';
import { toScanSummary } from './toScanSummary';

/** One scan with its reading, review, batch and image links, for review. */
export async function getExternalBallotScan({
  authUserId,
  scanId,
}: {
  authUserId: string;
  scanId: string;
}): Promise<ExternalBallotScanDetail> {
  const { scan } = await assertExternalBallotScanAccess({ authUserId, scanId });

  const [batch, countedCopy, urls] = await Promise.all([
    scan.batchId
      ? db.query.decisionExternalBallotBatches.findFirst({
          where: { id: scan.batchId },
          columns: {
            id: true,
            phaseId: true,
            taxonomyTermId: true,
            locale: true,
            firstBallotNumber: true,
            lastBallotNumber: true,
            snapshot: true,
          },
        })
      : undefined,
    scan.status === 'duplicate'
      ? findCountedCopy({
          processInstanceId: scan.processInstanceId,
          ballotNumber: scan.ballotNumber,
          scanId: scan.id,
        })
      : null,
    signExternalBallotScanUrls([
      scan.storagePath,
      ...(scan.rectifiedStoragePath ? [scan.rectifiedStoragePath] : []),
    ]),
  ]);

  return {
    ...toScanSummary({
      scan,
      snapshot: batch?.snapshot ?? null,
      imageUrl: scan.rectifiedStoragePath
        ? (urls.get(scan.rectifiedStoragePath) ?? null)
        : null,
    }),
    reading: scan.reading,
    review: scan.review,
    reviewedByProfileId: scan.reviewedByProfileId,
    batch: batch ?? null,
    countedCopy: countedCopy
      ? {
          scanId: countedCopy.id,
          countedAt: countedCopy.voteSubmission?.createdAt ?? null,
        }
      : null,
    originalUrl: urls.get(scan.storagePath) ?? null,
  };
}
