import { and, db, eq, isNull } from '@op/db/client';
import { decisionExternalBallotBatches } from '@op/db/schema';

import { ConflictError, NotFoundError } from '../../../utils/error';
import { getIndividualProfileId } from '../../access';
import { assertExternalBallotBatchAccess } from './externalBallotBatchAuth';
import type { ExternalBallotBatchSummary } from './schemas';
import { toExternalBallotBatchSummary } from './utils';

/** Marks a batch void, so a count accepts none of its ballots. A void is final. */
export const voidExternalBallotBatch = async ({
  authUserId,
  batchId,
}: {
  authUserId: string;
  batchId: string;
}): Promise<ExternalBallotBatchSummary> => {
  const batch = await db.query.decisionExternalBallotBatches.findFirst({
    where: { id: batchId },
    columns: { processInstanceId: true },
  });

  if (!batch) {
    throw new NotFoundError('Ballot batch', batchId);
  }

  await assertExternalBallotBatchAccess({
    authUserId,
    processInstanceId: batch.processInstanceId,
  });

  const [voided] = await db
    .update(decisionExternalBallotBatches)
    .set({
      voidedAt: new Date().toISOString(),
      voidedByProfileId: await getIndividualProfileId(authUserId),
    })
    .where(
      and(
        eq(decisionExternalBallotBatches.id, batchId),
        isNull(decisionExternalBallotBatches.voidedAt),
      ),
    )
    .returning();

  if (!voided) {
    throw new ConflictError('This ballot batch is already void.');
  }

  return toExternalBallotBatchSummary({
    ...voided,
    categoryName: voided.snapshot.categoryName,
  });
};
