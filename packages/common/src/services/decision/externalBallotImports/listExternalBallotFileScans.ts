import { db } from '@op/db/client';
import type { ExternalBallotScanStatus } from '@op/db/schema';

/**
 * Every scan of the files that `scanIds` start, with its status: a photo is
 * one scan, a PDF one per page. Each file's own scan lists its pages too.
 *
 * For the reading workflow: it checks no access, so no router may call it.
 */
export async function listExternalBallotFileScans({
  importId,
  scanIds,
}: {
  importId: string;
  scanIds: string[];
}): Promise<{ id: string; status: ExternalBallotScanStatus }[]> {
  const files = await db.query.decisionExternalBallotScans.findMany({
    where: { importId, id: { in: scanIds } },
    columns: { storagePath: true },
  });

  if (files.length === 0) {
    return [];
  }

  return db.query.decisionExternalBallotScans.findMany({
    where: {
      importId,
      storagePath: { in: files.map((file) => file.storagePath) },
    },
    columns: { id: true, status: true },
    orderBy: { storagePath: 'asc', pageIndex: 'asc' },
  });
}
