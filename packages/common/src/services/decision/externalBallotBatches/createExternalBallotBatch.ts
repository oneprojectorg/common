import { db, eq, sql } from '@op/db/client';
import { decisionExternalBallotBatches, processInstances } from '@op/db/schema';
import { externalBallotBatchSnapshotSchema } from '@op/types/externalBallotBatch';

import { ConflictError, ValidationError } from '../../../utils/error';
import { getIndividualProfileId } from '../../access';
import { resolvePhases } from '../instancePhases';
import { lockProcessInstanceOrThrow } from '../lockProcessInstance';
import { ExternalBallotUnavailableError } from './errors';
import {
  getExternalBallotRules,
  getBallotSelectionMark,
  getExternalBallot,
} from './externalBallot';
import { assertExternalBallotBatchAccess } from './externalBallotBatchAuth';
import type {
  CreateExternalBallotBatchInput,
  CreatedExternalBallotBatch,
} from './schemas';
import { toExternalBallotBatchSummary } from './utils';

/**
 * Records one issue of `count` ballots and takes their numbers from the
 * decision's counter. The result is the only copy of the ballots handed out:
 * no operation returns them again.
 */
export const createExternalBallotBatch = async ({
  authUserId,
  processInstanceId,
  taxonomyTermId,
  locale,
  count,
}: CreateExternalBallotBatchInput & {
  authUserId: string;
}): Promise<CreatedExternalBallotBatch> => {
  const decision = await assertExternalBallotBatchAccess({
    authUserId,
    processInstanceId,
  });
  const [issuedByProfileId, ballot] = await Promise.all([
    getIndividualProfileId(authUserId),
    getExternalBallot({
      instance: await resolvePhases({ instance: decision.instance }),
      profileId: decision.profileId,
      decisionName: decision.decisionName,
      taxonomyTermId,
    }),
  ]);
  // Checked before the write: a ballot the API cannot return would use its
  // numbers and never reach the admin.
  const parsed = externalBallotBatchSnapshotSchema.safeParse(ballot.snapshot);

  if (!parsed.success) {
    throw new ValidationError(
      'The ballot of this voting phase cannot be issued: its rules or proposals give a ballot that is not valid.',
    );
  }

  const snapshot = parsed.data;

  const batch = await db.transaction(async (tx) => {
    // Every writer that moves the phase or changes a selection takes this
    // lock. The ballot was built without it, because that reads on other
    // connections; what it depends on is read again here.
    const locked = await lockProcessInstanceOrThrow({
      db: tx,
      instanceId: processInstanceId,
    });
    const rules = await getExternalBallotRules({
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
      throw new ExternalBallotUnavailableError(rules.blocker);
    }

    const selectionMark = await getBallotSelectionMark({
      instanceId: processInstanceId,
      phaseId: rules.phase.phaseId,
      db: tx,
    });

    if (
      rules.phase.phaseId !== ballot.phaseId ||
      selectionMark !== ballot.selectionMark
    ) {
      throw new ConflictError(
        'The phase or its selection changed while the ballot was prepared. Issue it again.',
      );
    }

    const firstBallotNumber = locked.nextExternalBallotNumber;
    const lastBallotNumber = firstBallotNumber + count - 1;

    const [inserted] = await tx
      .insert(decisionExternalBallotBatches)
      .values({
        processInstanceId,
        phaseId: ballot.phaseId,
        taxonomyTermId: taxonomyTermId ?? null,
        locale,
        firstBallotNumber,
        lastBallotNumber,
        snapshot,
        issuedByProfileId,
      })
      .returning();

    if (!inserted) {
      throw new ConflictError(
        'The ballot batch was not created. Issue it again.',
      );
    }

    await tx
      .update(processInstances)
      .set({
        nextExternalBallotNumber: lastBallotNumber + 1,
        // Handing out ballot numbers is not an edit of the decision.
        updatedAt: sql`${processInstances.updatedAt}`,
      })
      .where(eq(processInstances.id, processInstanceId));

    return inserted;
  });

  return {
    batch: toExternalBallotBatchSummary({
      ...batch,
      categoryName: snapshot.categoryName,
    }),
    snapshot,
    logoUrl: decision.logoUrl,
    decisionUrl: decision.decisionUrl,
  };
};
