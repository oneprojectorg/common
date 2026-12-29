import { db } from '@op/db/client';

import { NotFoundError } from '../../../utils/error';
import { assertExternalBallotBatchAccess } from '../externalBallotBatches/externalBallotBatchAuth';

/**
 * Only an admin of the decision reads or changes its scans, as with its
 * batches. Gives the scan and the decision.
 */
export async function assertExternalBallotScanAccess({
  authUserId,
  scanId,
}: {
  authUserId: string;
  scanId: string;
}) {
  const scan = await db.query.decisionExternalBallotScans.findFirst({
    where: { id: scanId },
  });

  if (!scan) {
    throw new NotFoundError('External ballot scan', scanId);
  }

  const decision = await assertExternalBallotBatchAccess({
    authUserId,
    processInstanceId: scan.processInstanceId,
  });

  return { scan, decision };
}
