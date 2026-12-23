import { and, db, desc, eq, inArray } from '@op/db/client';
import { decisionExternalBallotScans } from '@op/db/schema';
import { z } from 'zod';

import {
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../../utils/db';
import { ValidationError } from '../../../utils/error';
import type { Paginated } from '../../../utils/pagination';
import { assertExternalBallotBatchAccess } from '../externalBallotBatches/externalBallotBatchAuth';
import type {
  ExternalBallotScanSummary,
  listExternalBallotScansInputSchema,
} from './schemas';
import { signExternalBallotScanUrls } from './storage';
import { toScanSummary } from './toScanSummary';

const cursorSchema = z.object({ createdAt: z.string(), id: z.uuid() });

/** The decision's scans, newest first, optionally of one import or statuses. */
export async function listExternalBallotScans({
  authUserId,
  processInstanceId,
  importId,
  status,
  cursor,
  limit,
}: z.infer<typeof listExternalBallotScansInputSchema> & {
  authUserId: string;
}): Promise<Paginated<ExternalBallotScanSummary>> {
  await assertExternalBallotBatchAccess({ authUserId, processInstanceId });

  const after = cursor ? parseCursor(cursor) : undefined;
  const scans = decisionExternalBallotScans;

  // Scans of one import share their creation time; the id breaks the tie.
  const rows = await db
    .select()
    .from(scans)
    .where(
      and(
        eq(scans.processInstanceId, processInstanceId),
        importId ? eq(scans.importId, importId) : undefined,
        status ? inArray(scans.status, status) : undefined,
        getCursorCondition({
          column: scans.createdAt,
          tieBreakerColumn: scans.id,
          cursor: after && { value: after.createdAt, id: after.id },
          direction: 'desc',
        }),
      ),
    )
    .orderBy(desc(scans.createdAt), desc(scans.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const batchIds = [
    ...new Set(page.flatMap((scan) => (scan.batchId ? [scan.batchId] : []))),
  ];
  const [batches, urls] = await Promise.all([
    batchIds.length === 0
      ? []
      : db.query.decisionExternalBallotBatches.findMany({
          where: { id: { in: batchIds } },
          columns: { id: true, snapshot: true },
        }),
    signExternalBallotScanUrls(
      page.flatMap((scan) =>
        scan.rectifiedStoragePath ? [scan.rectifiedStoragePath] : [],
      ),
    ),
  ]);
  const snapshots = new Map(batches.map((batch) => [batch.id, batch.snapshot]));
  const last = page[page.length - 1];

  return {
    items: page.map((scan) =>
      toScanSummary({
        scan,
        snapshot: scan.batchId ? (snapshots.get(scan.batchId) ?? null) : null,
        imageUrl: scan.rectifiedStoragePath
          ? (urls.get(scan.rectifiedStoragePath) ?? null)
          : null,
      }),
    ),
    next:
      rows.length > limit && last?.createdAt
        ? encodeCursor<z.infer<typeof cursorSchema>>({
            createdAt: last.createdAt,
            id: last.id,
          })
        : null,
  };
}

function parseCursor(cursor: string) {
  const parsed = cursorSchema.safeParse(decodeCursor<unknown>(cursor));

  if (!parsed.success) {
    throw new ValidationError('cursor is not a cursor of this list.');
  }

  return parsed.data;
}
