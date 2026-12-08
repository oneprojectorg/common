import { db } from '@op/db/client';
import { decisionExternalBallotBatches } from '@op/db/schema';
import { externalBallotBatchSnapshotSchema } from '@op/types/externalBallotBatch';

import { ConflictError, ValidationError } from '../../../utils/error';
import { getIndividualProfileId } from '../../access';
import { resolvePhases } from '../instancePhases';
import { lockProcessInstanceOrThrow } from '../lockProcessInstance';
import { ExternalBallotUnavailableError } from './errors';
import {
  getBallotRulesMark,
  getExternalBallotRules,
  getBallotSelectionMark,
  getExternalBallot,
} from './externalBallot';
import { assertExternalBallotBatchAccess } from './externalBallotBatchAuth';
import { getNextExternalBallotNumber } from './getNextExternalBallotNumber';
import type {
  CreateExternalBallotBatchInput,
  CreatedExternalBallotBatch,
} from './schemas';
import { toExternalBallotBatchSummary } from './utils';

/**
 * Records one issue of `count` ballots and gives them the numbers after the
 * decision's last batch. The result is the only copy of the ballots handed out:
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
  const { batch, snapshot } = await writeExternalBallotBatch({
    processInstanceId,
    taxonomyTermId,
    locale,
    count,
    issuedByProfileId,
    ballot,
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

/**
 * Writes the batch of a ballot that is already built, after it reads again
 * under the lock what the ballot depends on. Apart from
 * {@link createExternalBallotBatch} so a test can pass a ballot that the
 * builder never gives.
 */
export const writeExternalBallotBatch = async ({
  processInstanceId,
  taxonomyTermId,
  locale,
  count,
  issuedByProfileId,
  ballot,
}: CreateExternalBallotBatchInput & {
  issuedByProfileId: string;
  ballot: Awaited<ReturnType<typeof getExternalBallot>>;
}) => {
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
          status: locked.status,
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
      getBallotRulesMark(rules.phase) !== ballot.rulesMark ||
      selectionMark !== ballot.selectionMark
    ) {
      throw new ConflictError(
        'The phase, its rules or its selection changed while the ballot was prepared. Issue it again.',
      );
    }

    // Read under the lock, so two issues cannot take the same numbers.
    const firstBallotNumber = await getNextExternalBallotNumber({
      processInstanceId,
      db: tx,
    });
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

    return inserted;
  });

  return { batch, snapshot };
};
