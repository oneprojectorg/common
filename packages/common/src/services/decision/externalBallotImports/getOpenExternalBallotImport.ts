import { and, db, desc, eq, exists, notInArray } from '@op/db/client';
import {
  decisionExternalBallotImports,
  decisionExternalBallotScans,
} from '@op/db/schema';

import { assertExternalBallotBatchAccess } from '../externalBallotBatches/externalBallotBatchAuth';
import { TERMINAL_EXTERNAL_BALLOT_SCAN_STATUSES } from './constants';
import type { ExternalBallotImportSummary } from './schemas';

/**
 * The newest import that still has a scan the admin has not counted, set
 * aside or removed; null when every import is done. "Add paper ballots"
 * reopens it.
 */
export async function getOpenExternalBallotImport({
  authUserId,
  processInstanceId,
}: {
  authUserId: string;
  processInstanceId: string;
}): Promise<ExternalBallotImportSummary | null> {
  await assertExternalBallotBatchAccess({ authUserId, processInstanceId });

  const imports = decisionExternalBallotImports;
  const scans = decisionExternalBallotScans;
  const [open] = await db
    .select({
      id: imports.id,
      processInstanceId: imports.processInstanceId,
      uploadedByProfileId: imports.uploadedByProfileId,
      fileCount: imports.fileCount,
      finishedAt: imports.finishedAt,
      createdAt: imports.createdAt,
    })
    .from(imports)
    .where(
      and(
        eq(imports.processInstanceId, processInstanceId),
        exists(
          db
            .select({ id: scans.id })
            .from(scans)
            .where(
              and(
                eq(scans.importId, imports.id),
                notInArray(scans.status, [
                  ...TERMINAL_EXTERNAL_BALLOT_SCAN_STATUSES,
                ]),
              ),
            ),
        ),
      ),
    )
    .orderBy(desc(imports.createdAt), desc(imports.id))
    .limit(1);

  return open ?? null;
}
