import { and, db, eq, inArray, ne } from '@op/db/client';
import {
  decisionExternalBallotScans,
  decisionsVoteProposals,
  decisionsVoteSubmissions,
} from '@op/db/schema';
import { logger } from '@op/logging';

import { CommonError } from '../../../utils/error';
import { getIndividualProfileId } from '../../access';
import { getExternalBallotRules } from '../externalBallotBatches/externalBallot';
import { assertExternalBallotBatchAccess } from '../externalBallotBatches/externalBallotBatchAuth';
import { resolvePhases } from '../instancePhases';
import { lockProcessInstanceOrThrow } from '../lockProcessInstance';
import {
  buildVoteData,
  buildVotingSchemaResult,
  checkBallot,
  getCurrentPhaseConfig,
} from '../voting';
import { ExternalBallotCountRefusedError } from './errors';
import { findCountedCopy } from './resolveScanState';
import { getBallotSelection, getEffectiveChoices } from './scanStatus';
import type {
  CountedExternalBallotScans,
  ExternalBallotCountRefusal,
} from './schemas';

const refuse = (reason: ExternalBallotCountRefusal): never => {
  throw new ExternalBallotCountRefusedError(reason);
};

/**
 * Counts each scan as a paper vote, after the admin confirmed it: one
 * transaction per scan, so one refused sheet does not hold back the others.
 * Gives the scans counted and, for the rest, why not.
 */
export async function countExternalBallotScans({
  authUserId,
  processInstanceId,
  scanIds,
}: {
  authUserId: string;
  processInstanceId: string;
  scanIds: string[];
}): Promise<CountedExternalBallotScans> {
  await assertExternalBallotBatchAccess({ authUserId, processInstanceId });
  const castByProfileId = await getIndividualProfileId(authUserId);

  const result: CountedExternalBallotScans = {
    counted: [],
    reviewedCount: 0,
    refused: [],
  };

  // One at a time: each takes the decision's lock, so they would queue anyway.
  for (const scanId of new Set(scanIds)) {
    try {
      const { isReviewed } = await countExternalBallotScan({
        processInstanceId,
        scanId,
        castByProfileId,
      });
      result.counted.push(scanId);
      result.reviewedCount += isReviewed ? 1 : 0;
    } catch (error) {
      if (error instanceof ExternalBallotCountRefusedError) {
        result.refused.push({ scanId, reason: error.reason });
      } else {
        logger.error('Could not count an external ballot scan', {
          error,
          scanId,
        });
        result.refused.push({ scanId, reason: 'failed' });
      }
    }
  }

  // No `voteSubmitted` event: a paper vote has no voter to notify.
  return result;
}

async function countExternalBallotScan({
  processInstanceId,
  scanId,
  castByProfileId,
}: {
  processInstanceId: string;
  scanId: string;
  castByProfileId: string;
}): Promise<{ isReviewed: boolean }> {
  return db.transaction(async (tx) => {
    // Every writer that moves the phase takes this lock, so the phase read
    // here stays current until the vote is written.
    const locked = await lockProcessInstanceOrThrow({
      db: tx,
      instanceId: processInstanceId,
    });
    const instance = await resolvePhases({
      instance: { id: processInstanceId, ...locked },
      db: tx,
    });
    const rules = await getExternalBallotRules({ instance, db: tx });
    const phaseConfig = getCurrentPhaseConfig(instance);

    if (rules.blocker !== null || !phaseConfig?.allowDecisions) {
      return refuse('ballots_unavailable');
    }

    const scans = decisionExternalBallotScans;
    const [scan] = await tx
      .select()
      .from(scans)
      .where(
        and(
          eq(scans.id, scanId),
          eq(scans.processInstanceId, processInstanceId),
        ),
      )
      .for('update');

    if (!scan) {
      return refuse('not_found');
    }

    if (scan.status === 'counted') {
      return refuse('already_counted');
    }

    if (scan.status === 'duplicate') {
      return refuse('duplicate');
    }

    if (
      scan.status !== 'ready' &&
      !(scan.status === 'needs_review' && scan.review)
    ) {
      return refuse('not_countable');
    }

    const batch =
      scan.batchId && scan.ballotNumber !== null
        ? await tx.query.decisionExternalBallotBatches.findFirst({
            where: { id: scan.batchId, processInstanceId },
          })
        : undefined;

    if (!batch || scan.ballotNumber === null) {
      return refuse('no_batch');
    }

    if (batch.phaseId !== phaseConfig.phaseId) {
      return refuse('phase_closed');
    }

    if (batch.snapshot.isRanked !== phaseConfig.ranked) {
      return refuse('rules_changed');
    }

    const countedCopy = await findCountedCopy({
      processInstanceId,
      ballotNumber: scan.ballotNumber,
      scanId,
      db: tx,
    });

    if (countedCopy) {
      return refuse('duplicate');
    }

    // Read against the batch's snapshot (ADR 0025), then against the phase's
    // rules with the validators every channel shares.
    const { selectedProposalIds, problems } = getBallotSelection({
      choices: getEffectiveChoices({
        reading: scan.reading,
        review: scan.review,
        isRanked: batch.snapshot.isRanked,
      }),
      snapshot: batch.snapshot,
    });

    if (problems.length > 0) {
      return refuse('invalid_selection');
    }

    const eligibleProposals = await tx.query.proposals.findMany({
      where: { id: { in: selectedProposalIds }, processInstanceId },
      columns: { id: true, proposalData: true, formSchemaId: true },
    });
    const { selectionErrors, budgetErrors, pricing, selections, totalCost } =
      await checkBallot({
        selectedProposalIds,
        phaseConfig,
        processInstance: instance,
        eligibleProposals,
      });

    if (selectionErrors.length > 0) {
      return refuse('invalid_selection');
    }

    if (budgetErrors.length > 0) {
      return refuse('over_budget');
    }

    const voteData = buildVoteData({
      schemaVersion: '1.0.0',
      schemaType: buildVotingSchemaResult(phaseConfig).schemaType,
      submissionMetadata: {
        channel: 'paper',
        ballotNumber: scan.ballotNumber,
      },
      // A paper vote has no voter; the scan it was read from signs it.
      signerId: scan.id,
      selectedProposalIds,
      pricing,
      selections,
      totalCost,
    });

    const [submission] = await tx
      .insert(decisionsVoteSubmissions)
      .values({
        processInstanceId,
        submittedByProfileId: null,
        externalBallotScanId: scan.id,
        castByProfileId,
        source: 'paper',
        voteData,
        signature: voteData.validationSignature,
      })
      .returning({ id: decisionsVoteSubmissions.id });

    if (!submission) {
      throw new CommonError('Failed to create vote submission');
    }

    await tx.insert(decisionsVoteProposals).values(
      selectedProposalIds.map((proposalId, index) => ({
        voteSubmissionId: submission.id,
        proposalId,
        rank: phaseConfig.ranked ? index + 1 : null,
      })),
    );

    await tx
      .update(scans)
      .set({ status: 'counted', voteSubmissionId: submission.id })
      .where(eq(scans.id, scan.id));

    // The first copy wins: other scans of this sheet now read as duplicates.
    await tx
      .update(scans)
      .set({ status: 'duplicate' })
      .where(
        and(
          eq(scans.processInstanceId, processInstanceId),
          eq(scans.ballotNumber, scan.ballotNumber),
          inArray(scans.status, ['ready', 'needs_review']),
          ne(scans.id, scan.id),
        ),
      );

    return { isReviewed: scan.review !== null };
  });
}
