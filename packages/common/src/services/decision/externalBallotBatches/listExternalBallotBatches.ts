import { and, count, db, desc, eq, lt, sql } from '@op/db/client';
import {
  decisionExternalBallotBatches,
  decisionExternalBallotScans,
} from '@op/db/schema';
import { z } from 'zod';

import { decodeCursor, encodeCursor } from '../../../utils/db';
import { ValidationError } from '../../../utils/error';
import type { Paginated } from '../../../utils/pagination';
import { assertExternalBallotBatchAccess } from './externalBallotBatchAuth';
import type { ExternalBallotBatchListItem } from './schemas';

// Ballot numbers only grow, and one is unique in a decision, so the first
// number of a batch orders the batches newest first with no tie.
const cursorSchema = z.object({ firstBallotNumber: z.int() });

/**
 * The decision's batches, newest first, without the proposals they show, each
 * with the number of its sheets counted so far.
 */
export const listExternalBallotBatches = async ({
  authUserId,
  processInstanceId,
  cursor,
  limit,
}: {
  authUserId: string;
  processInstanceId: string;
  cursor?: string | null;
  limit: number;
}): Promise<Paginated<ExternalBallotBatchListItem>> => {
  await assertExternalBallotBatchAccess({ authUserId, processInstanceId });

  const after = cursor ? parseCursor(cursor) : undefined;

  const counted = db
    .select({
      batchId: decisionExternalBallotScans.batchId,
      countedCount: count().as('counted_count'),
    })
    .from(decisionExternalBallotScans)
    .where(
      and(
        eq(decisionExternalBallotScans.processInstanceId, processInstanceId),
        eq(decisionExternalBallotScans.status, 'counted'),
      ),
    )
    .groupBy(decisionExternalBallotScans.batchId)
    .as('counted');

  // db.select: reads one key of the snapshot, not the list of proposals in it.
  const rows = await db
    .select({
      id: decisionExternalBallotBatches.id,
      processInstanceId: decisionExternalBallotBatches.processInstanceId,
      firstBallotNumber: decisionExternalBallotBatches.firstBallotNumber,
      lastBallotNumber: decisionExternalBallotBatches.lastBallotNumber,
      categoryName: sql<
        string | null
      >`${decisionExternalBallotBatches.snapshot}->>'categoryName'`,
      locale: decisionExternalBallotBatches.locale,
      createdAt: decisionExternalBallotBatches.createdAt,
      issuedByProfileId: decisionExternalBallotBatches.issuedByProfileId,
      countedCount: sql<number>`coalesce(${counted.countedCount}, 0)::int`,
    })
    .from(decisionExternalBallotBatches)
    .leftJoin(counted, eq(counted.batchId, decisionExternalBallotBatches.id))
    .where(
      and(
        eq(decisionExternalBallotBatches.processInstanceId, processInstanceId),
        after === undefined
          ? undefined
          : lt(decisionExternalBallotBatches.firstBallotNumber, after),
      ),
    )
    .orderBy(desc(decisionExternalBallotBatches.firstBallotNumber))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const last = page[page.length - 1];

  return {
    items: page,
    next:
      rows.length > limit && last
        ? encodeCursor<z.infer<typeof cursorSchema>>({
            firstBallotNumber: last.firstBallotNumber,
          })
        : null,
  };
};

function parseCursor(cursor: string): number {
  const parsed = cursorSchema.safeParse(decodeCursor<unknown>(cursor));

  if (!parsed.success) {
    throw new ValidationError('cursor is not a cursor of this list.');
  }

  return parsed.data.firstBallotNumber;
}
