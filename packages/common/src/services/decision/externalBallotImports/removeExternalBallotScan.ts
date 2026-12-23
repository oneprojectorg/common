import { assertExternalBallotScanAccess } from './externalBallotScanAuth';
import type { ExternalBallotScanState } from './schemas';
import { writeUncountedExternalBallotScan } from './writeExternalBallotScan';

/**
 * Takes a scan out of its import, typically a second photo of a sheet. The
 * row stays, as `removed`, so every image taken is accounted for.
 */
export async function removeExternalBallotScan({
  authUserId,
  scanId,
}: {
  authUserId: string;
  scanId: string;
}): Promise<ExternalBallotScanState> {
  await assertExternalBallotScanAccess({ authUserId, scanId });

  return writeUncountedExternalBallotScan({
    scanId,
    change: () => ({ status: 'removed', asideReason: null }),
  });
}
