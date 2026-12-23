import { ConflictError } from '../../../utils/error';
import { externalBallotScanIsSetAside } from './constants';
import { assertExternalBallotScanAccess } from './externalBallotScanAuth';
import { resolveExternalBallotScanState } from './resolveScanState';
import type { ExternalBallotScanState } from './schemas';
import { writeUncountedExternalBallotScan } from './writeExternalBallotScan';

/**
 * Undoes a set-aside or a removal: the scan takes the status its reading and
 * review give, as if it had never been set aside.
 */
export async function restoreExternalBallotScan({
  authUserId,
  scanId,
}: {
  authUserId: string;
  scanId: string;
}): Promise<ExternalBallotScanState> {
  await assertExternalBallotScanAccess({ authUserId, scanId });

  return writeUncountedExternalBallotScan({
    scanId,
    change: async (scan, tx) => {
      if (!externalBallotScanIsSetAside(scan.status)) {
        throw new ConflictError(
          'Only a ballot that was set aside or removed can be restored.',
        );
      }

      const state = await resolveExternalBallotScanState({
        scan,
        readNumber: scan.reading?.sheetNumber.value ?? null,
        db: tx,
      });

      return { ...state, asideReason: null };
    },
  });
}
