import { and, db, desc, eq, lt, sql } from '@op/db/client';
import { decisionBallotBatches } from '@op/db/schema';
import { z } from 'zod';

import { decodeCursor, encodeCursor } from '../../../utils/db';
import { ValidationError } from '../../../utils/error';
import type { Paginated } from '../../../utils/pagination';
import { assertBallotBatchAccess } from './ballotBatchAuth';
import type { BallotBatchSummary } from './schemas';
import { toBallotBatchSummary } from './utils';

// Sheet numbers only grow, and one is unique in a decision, so the first
// number of a batch orders the batches newest first with no tie.
const cursorSchema = z.object({ firstSheetNumber: z.int() });

/** The decision's print batches, newest first, without the proposals they printed. */
export const listBallotBatches = async ({
  authUserId,
  processInstanceId,
  cursor,
  limit,
}: {
  authUserId: string;
  processInstanceId: string;
  cursor?: string | null;
  limit: number;
}): Promise<Paginated<BallotBatchSummary>> => {
  await assertBallotBatchAccess({ authUserId, processInstanceId });

  const after = cursor ? parseCursor(cursor) : undefined;

  // db.select: reads one key of the snapshot, not the list of proposals in it.
  const rows = await db
    .select({
      id: decisionBallotBatches.id,
      processInstanceId: decisionBallotBatches.processInstanceId,
      firstSheetNumber: decisionBallotBatches.firstSheetNumber,
      lastSheetNumber: decisionBallotBatches.lastSheetNumber,
      categoryName: sql<
        string | null
      >`${decisionBallotBatches.snapshot}->>'categoryName'`,
      locale: decisionBallotBatches.locale,
      createdAt: decisionBallotBatches.createdAt,
      voidedAt: decisionBallotBatches.voidedAt,
      printedByProfileId: decisionBallotBatches.printedByProfileId,
    })
    .from(decisionBallotBatches)
    .where(
      and(
        eq(decisionBallotBatches.processInstanceId, processInstanceId),
        after === undefined
          ? undefined
          : lt(decisionBallotBatches.firstSheetNumber, after),
      ),
    )
    .orderBy(desc(decisionBallotBatches.firstSheetNumber))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const last = page[page.length - 1];

  return {
    items: page.map(toBallotBatchSummary),
    next:
      rows.length > limit && last
        ? encodeCursor<z.infer<typeof cursorSchema>>({
            firstSheetNumber: last.firstSheetNumber,
          })
        : null,
  };
};

function parseCursor(cursor: string): number {
  const parsed = cursorSchema.safeParse(decodeCursor<unknown>(cursor));

  if (!parsed.success) {
    throw new ValidationError('cursor is not a cursor of this list.');
  }

  return parsed.data.firstSheetNumber;
}
