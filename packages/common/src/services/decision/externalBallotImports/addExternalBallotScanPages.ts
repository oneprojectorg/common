import { and, asc, db, eq, lt } from '@op/db/client';
import { decisionExternalBallotScans } from '@op/db/schema';

import { NotFoundError, ValidationError } from '../../../utils/error';
import { MAX_EXTERNAL_BALLOT_SCAN_PAGES } from './constants';

/**
 * Gives every page of an uploaded PDF its own scan: the file's first scan is
 * page 0, and this adds pages 1 to `pageCount - 1`. Safe to repeat. Returns
 * the scan ids of every page, first page first.
 *
 * For the reading workflow: it checks no access, so no router may call it.
 * The caller broadcasts `Channels.decisionExternalBallotScans` after it.
 */
export async function addExternalBallotScanPages({
  scanId,
  pageCount,
}: {
  /** The scan of the file's first page. */
  scanId: string;
  pageCount: number;
}): Promise<{ processInstanceId: string; scanIds: string[] }> {
  if (
    !Number.isInteger(pageCount) ||
    pageCount < 1 ||
    pageCount > MAX_EXTERNAL_BALLOT_SCAN_PAGES
  ) {
    throw new ValidationError(
      `A file can hold 1 to ${MAX_EXTERNAL_BALLOT_SCAN_PAGES} ballot pages.`,
    );
  }

  const first = await db.query.decisionExternalBallotScans.findFirst({
    where: { id: scanId },
    columns: {
      importId: true,
      processInstanceId: true,
      storagePath: true,
    },
  });

  if (!first) {
    throw new NotFoundError('External ballot scan', scanId);
  }

  const scans = decisionExternalBallotScans;

  if (pageCount > 1) {
    await db
      .insert(scans)
      .values(
        Array.from({ length: pageCount - 1 }, (_, index) => ({
          ...first,
          pageIndex: index + 1,
          status: 'pending' as const,
        })),
      )
      .onConflictDoNothing({ target: [scans.storagePath, scans.pageIndex] });
  }

  const pages = await db
    .select({ id: scans.id })
    .from(scans)
    .where(
      and(
        eq(scans.importId, first.importId),
        eq(scans.storagePath, first.storagePath),
        lt(scans.pageIndex, pageCount),
      ),
    )
    .orderBy(asc(scans.pageIndex));

  return {
    processInstanceId: first.processInstanceId,
    scanIds: pages.map((page) => page.id),
  };
}
