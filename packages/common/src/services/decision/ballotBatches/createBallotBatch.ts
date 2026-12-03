import { db, eq, sql } from '@op/db/client';
import { decisionBallotBatches, processInstances } from '@op/db/schema';

import { CommonError, ConflictError } from '../../../utils/error';
import { getIndividualProfileId } from '../../access';
import { resolvePhases } from '../instancePhases';
import { lockProcessInstanceOrThrow } from '../lockProcessInstance';
import { assertBallotBatchAccess } from './ballotBatchAuth';
import { getBallotSheet } from './ballotSheet';
import type { CreateBallotBatchInput, CreatedBallotBatch } from './schemas';
import { toBallotBatchSummary } from './utils';

/**
 * Records one print of `count` sheets and takes their numbers from the
 * decision's counter. The result is the only copy of the sheets handed out:
 * no operation returns them again.
 */
export const createBallotBatch = async ({
  authUserId,
  processInstanceId,
  taxonomyTermId,
  locale,
  count,
}: CreateBallotBatchInput & {
  authUserId: string;
}): Promise<CreatedBallotBatch> => {
  const decision = await assertBallotBatchAccess({
    authUserId,
    processInstanceId,
  });
  const [printedByProfileId, { phaseId, snapshot }] = await Promise.all([
    getIndividualProfileId(authUserId),
    getBallotSheet({
      instance: await resolvePhases({ instance: decision.instance }),
      profileId: decision.profileId,
      decisionName: decision.decisionName,
      taxonomyTermId,
    }),
  ]);

  const batch = await db.transaction(async (tx) => {
    const locked = await lockProcessInstanceOrThrow({
      db: tx,
      instanceId: processInstanceId,
    });

    if (locked.currentStateId !== phaseId) {
      throw new ConflictError(
        'The decision changed phase while the ballot was prepared. Print again.',
      );
    }

    const firstSheetNumber = locked.nextBallotSheetNumber;
    const lastSheetNumber = firstSheetNumber + count - 1;

    const [inserted] = await tx
      .insert(decisionBallotBatches)
      .values({
        processInstanceId,
        phaseId,
        taxonomyTermId: taxonomyTermId ?? null,
        locale,
        firstSheetNumber,
        lastSheetNumber,
        snapshot,
        printedByProfileId,
      })
      .returning();

    if (!inserted) {
      throw new CommonError('Failed to create the ballot batch');
    }

    await tx
      .update(processInstances)
      .set({
        nextBallotSheetNumber: lastSheetNumber + 1,
        // Handing out sheet numbers is not an edit of the decision.
        updatedAt: sql`${processInstances.updatedAt}`,
      })
      .where(eq(processInstances.id, processInstanceId));

    return inserted;
  });

  return {
    batch: toBallotBatchSummary({
      ...batch,
      categoryName: snapshot.categoryName,
    }),
    snapshot,
    logoUrl: decision.logoUrl,
    decisionUrl: decision.decisionUrl,
  };
};
