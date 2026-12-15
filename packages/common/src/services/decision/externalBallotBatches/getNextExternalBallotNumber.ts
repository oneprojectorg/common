import { type DbClient, db as defaultDb, desc, eq } from '@op/db/client';
import { decisionExternalBallotBatches } from '@op/db/schema';

/**
 * The number the next external ballot of a decision takes: one more than the
 * last number of its newest batch, or 1 before the first batch. A caller that
 * issues ballots must hold the lock on the instance row, or two issues can
 * read the same number.
 */
export async function getNextExternalBallotNumber({
  processInstanceId,
  db = defaultDb,
}: {
  processInstanceId: string;
  db?: DbClient;
}): Promise<number> {
  // Ballot numbers only grow, so the batch with the highest first number
  // holds the highest last number. The unique index serves this read.
  const [newest] = await db
    .select({
      lastBallotNumber: decisionExternalBallotBatches.lastBallotNumber,
    })
    .from(decisionExternalBallotBatches)
    .where(
      eq(decisionExternalBallotBatches.processInstanceId, processInstanceId),
    )
    .orderBy(desc(decisionExternalBallotBatches.firstBallotNumber))
    .limit(1);

  return newest ? newest.lastBallotNumber + 1 : 1;
}
