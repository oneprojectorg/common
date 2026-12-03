import { and, db, eq, isNull } from '@op/db/client';
import { decisionBallotBatches } from '@op/db/schema';

import { ConflictError, NotFoundError } from '../../../utils/error';
import { getIndividualProfileId } from '../../access';
import { assertBallotBatchAccess } from './ballotBatchAuth';
import type { BallotBatchSummary } from './schemas';
import { toBallotBatchSummary } from './utils';

/** Marks a batch void, so a count accepts none of its sheets. A void is final. */
export const voidBallotBatch = async ({
  authUserId,
  batchId,
}: {
  authUserId: string;
  batchId: string;
}): Promise<BallotBatchSummary> => {
  const batch = await db.query.decisionBallotBatches.findFirst({
    where: { id: batchId },
    columns: { processInstanceId: true },
  });

  if (!batch) {
    throw new NotFoundError('Ballot batch', batchId);
  }

  await assertBallotBatchAccess({
    authUserId,
    processInstanceId: batch.processInstanceId,
  });

  const [voided] = await db
    .update(decisionBallotBatches)
    .set({
      voidedAt: new Date().toISOString(),
      voidedByProfileId: await getIndividualProfileId(authUserId),
    })
    .where(
      and(
        eq(decisionBallotBatches.id, batchId),
        isNull(decisionBallotBatches.voidedAt),
      ),
    )
    .returning();

  if (!voided) {
    throw new ConflictError('This ballot batch is already void.');
  }

  return toBallotBatchSummary({
    ...voided,
    categoryName: voided.snapshot.categoryName,
  });
};
