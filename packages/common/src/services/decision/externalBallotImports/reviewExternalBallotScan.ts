import type { ExternalBallotReview } from '@op/db/schema';

import { getIndividualProfileId } from '../../access';
import { externalBallotScanIsSetAside } from './constants';
import { assertExternalBallotScanAccess } from './externalBallotScanAuth';
import { resolveExternalBallotScanState } from './resolveScanState';
import type { ExternalBallotScanState } from './schemas';
import { writeUncountedExternalBallotScan } from './writeExternalBallotScan';

/**
 * Saves the admin's corrections over the reading, matches the batch by the
 * corrected number and derives the status again. A scan set aside keeps its
 * status; restoring it derives one from the review.
 */
export async function reviewExternalBallotScan({
  authUserId,
  scanId,
  review,
}: {
  authUserId: string;
  scanId: string;
  review: ExternalBallotReview;
}): Promise<ExternalBallotScanState> {
  await assertExternalBallotScanAccess({ authUserId, scanId });
  const reviewedByProfileId = await getIndividualProfileId(authUserId);

  return writeUncountedExternalBallotScan({
    scanId,
    change: async (scan, tx) => {
      const state = await resolveExternalBallotScanState({
        scan: { ...scan, review },
        readNumber: scan.reading?.sheetNumber.value ?? null,
        db: tx,
      });

      return {
        review,
        reviewedByProfileId,
        reviewedAt: new Date().toISOString(),
        ballotNumber: state.ballotNumber,
        batchId: state.batchId,
        ...(!externalBallotScanIsSetAside(scan.status) && {
          status: state.status,
        }),
      };
    },
  });
}
