import { db, eq, sql } from '@op/db/client';
import { decisionBallotBatches, processInstances } from '@op/db/schema';
import { ballotBatchSnapshotSchema } from '@op/types/ballotBatch';

import { ConflictError, ValidationError } from '../../../utils/error';
import { getIndividualProfileId } from '../../access';
import { resolvePhases } from '../instancePhases';
import { lockProcessInstanceOrThrow } from '../lockProcessInstance';
import { assertBallotBatchAccess } from './ballotBatchAuth';
import {
  getBallotPrintRules,
  getBallotSelectionMark,
  getBallotSheet,
} from './ballotSheet';
import { BallotPrintUnavailableError } from './errors';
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
  const [printedByProfileId, sheet] = await Promise.all([
    getIndividualProfileId(authUserId),
    getBallotSheet({
      instance: await resolvePhases({ instance: decision.instance }),
      profileId: decision.profileId,
      decisionName: decision.decisionName,
      taxonomyTermId,
    }),
  ]);
  // Checked before the write: a sheet the API cannot return would use its
  // numbers and never reach the printer.
  const parsed = ballotBatchSnapshotSchema.safeParse(sheet.snapshot);

  if (!parsed.success) {
    throw new ValidationError(
      'The ballot of this voting phase cannot be printed: its rules or proposals give a sheet that is not valid.',
    );
  }

  const snapshot = parsed.data;

  const batch = await db.transaction(async (tx) => {
    // Every writer that moves the phase or changes a selection takes this
    // lock. The sheet was built without it, because that reads on other
    // connections; what it depends on is read again here.
    const locked = await lockProcessInstanceOrThrow({
      db: tx,
      instanceId: processInstanceId,
    });
    const rules = await getBallotPrintRules({
      instance: await resolvePhases({
        instance: {
          id: processInstanceId,
          instanceData: locked.instanceData,
          currentStateId: locked.currentStateId,
        },
        db: tx,
      }),
      db: tx,
    });

    if (rules.blocker !== null) {
      throw new BallotPrintUnavailableError(rules.blocker);
    }

    const selectionMark = await getBallotSelectionMark({
      instanceId: processInstanceId,
      phaseId: rules.phase.phaseId,
      db: tx,
    });

    if (
      rules.phase.phaseId !== sheet.phaseId ||
      selectionMark !== sheet.selectionMark
    ) {
      throw new ConflictError(
        'The phase or its selection changed while the ballot was prepared. Print again.',
      );
    }

    const firstSheetNumber = locked.nextBallotSheetNumber;
    const lastSheetNumber = firstSheetNumber + count - 1;

    const [inserted] = await tx
      .insert(decisionBallotBatches)
      .values({
        processInstanceId,
        phaseId: sheet.phaseId,
        taxonomyTermId: taxonomyTermId ?? null,
        locale,
        firstSheetNumber,
        lastSheetNumber,
        snapshot,
        printedByProfileId,
      })
      .returning();

    if (!inserted) {
      throw new ConflictError('The ballot batch was not created. Print again.');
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
