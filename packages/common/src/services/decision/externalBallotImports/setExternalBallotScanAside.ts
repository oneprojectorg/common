import type { ExternalBallotAsideReason } from '@op/db/schema';

import { assertExternalBallotScanAccess } from './externalBallotScanAuth';
import type { ExternalBallotScanState } from './schemas';
import { writeUncountedExternalBallotScan } from './writeExternalBallotScan';

/** Keeps the scan out of the count, with the admin's reason. */
export async function setExternalBallotScanAside({
  authUserId,
  scanId,
  reason,
}: {
  authUserId: string;
  scanId: string;
  reason: ExternalBallotAsideReason;
}): Promise<ExternalBallotScanState> {
  await assertExternalBallotScanAccess({ authUserId, scanId });

  return writeUncountedExternalBallotScan({
    scanId,
    change: () => ({ status: 'not_counted', asideReason: reason }),
  });
}
