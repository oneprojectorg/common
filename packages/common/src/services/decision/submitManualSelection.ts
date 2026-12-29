import { trackResultsPublished } from '@op/analytics';
import { and, db, desc, eq, inArray } from '@op/db/client';
import {
  ProcessStatus,
  decisionTransitionProposals,
  stateTransitionHistory,
} from '@op/db/schema';
import { Events, event } from '@op/events';
import { logger } from '@op/logging';
import type { User } from '@op/supabase/lib';
import { waitUntil } from '@vercel/functions';
import { permission } from 'access-zones';

import {
  CommonError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../utils';
import { assertProfileAccess, assertUserByAuthId } from '../assert';
import { attachProposalsToTransition } from './attachProposalsToTransition';
import { getProposalIdsForPhase } from './getProposalsForPhase';
import { getPhases } from './instancePhases';
import { isLegacyInstanceData } from './isLegacyInstance';
import { lockProcessInstance } from './lockProcessInstance';
import { type ProcessResultsOutcome, processResults } from './processResults';
import {
  RESULT_NOTIFICATION_MESSAGE_MAX_LENGTH,
  type ResultNotificationMessages,
  resultNotificationMessagesSchema,
} from './resultNotificationTemplate';
import { runGenerateReviewAssignments } from './runGenerateReviewAssignments';
import { isLastPhase } from './schemas/instanceData';
import {
  type ProposalAllocation,
  proposalAllocationSchema,
} from './schemas/selection';
import type {
  ManualSelectionAudit,
  TransitionData,
} from './schemas/transitionData';
import { sendManualSelectionsConfirmed } from './sendManualSelectionsConfirmed';
import { getInstanceCurrentPhase } from './utils/instance';
import { getPreviousPhases } from './utils/phaseOrder';
import { isReviewPhase } from './utils/phaseSettings';

export interface SubmitManualSelectionInput {
  processInstanceId: string;
  proposalIds: string[];
  resultNotifications?: ResultNotificationMessages;
  /**
   * The amount awarded to each selected proposal, written to the result's
   * selection rows. Final phase only; when given it must name every selected
   * proposal exactly once.
   */
  allocations?: ProposalAllocation[];
  user: User;
}

/**
 * Admin-driven manual selection for the current phase's inbound transition.
 *
 * One-shot: UPDATEs the existing `stateTransitionHistory` row (stamping
 * `transitionData.manualSelection`) and attaches the chosen proposals. A
 * transition held for approval already carries the pipeline's selection; the
 * admin's list replaces it.
 * `SELECT ... FOR UPDATE` serializes concurrent submits; throws `ConflictError`
 * if the latest transition is no longer into `currentStateId`.
 */
export async function submitManualSelection({
  processInstanceId,
  proposalIds,
  resultNotifications,
  allocations,
  user,
}: SubmitManualSelectionInput): Promise<void> {
  const uniqueProposalIds = [...new Set(proposalIds)];

  const [dbUser, instance] = await Promise.all([
    assertUserByAuthId(user.id),
    db.query.processInstances.findFirst({
      where: { id: processInstanceId },
    }),
  ]);

  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  if (!instance.profileId) {
    throw new CommonError(
      'Decision instance does not have an associated profile',
    );
  }

  if (!dbUser.profileId) {
    throw new UnauthorizedError('User must have an active profile');
  }

  await assertProfileAccess({
    user,
    profileId: instance.profileId,
    permissions: { decisions: permission.ADMIN },
  });

  if (instance.status !== ProcessStatus.PUBLISHED) {
    throw new ValidationError(
      'Manual selection is only available for published instances',
    );
  }

  const currentStateId = instance.currentStateId;
  if (!currentStateId) {
    throw new ValidationError('Instance has no current phase set');
  }

  if (isLegacyInstanceData(instance.instanceData)) {
    throw new ValidationError(
      'Manual selection is not available for this instance',
    );
  }

  // Before the transaction opens, so a rejection lands before anything
  // publishes. Whether this phase publishes at all is decided under the lock.
  const composedNotifications = resultNotifications
    ? parseResultNotifications(resultNotifications)
    : undefined;
  const allocatedByProposalId = parseAllocations({
    allocations,
    proposalIds: uniqueProposalIds,
  });

  const now = new Date().toISOString();
  const byProfileId = dbUser.profileId;
  let previousPhaseId: string | null = null;
  let transitionHistoryId: string | null = null;
  let reviewAssignmentInput:
    | Parameters<typeof runGenerateReviewAssignments>[0]
    | null = null;

  const resultsOutcome = await db.transaction(async (tx) => {
    // Lock the instance row so a concurrent advancePhase can't move the
    // phase out from under us, then re-verify state inside the lock.
    const lockedInstance = await lockProcessInstance({
      db: tx,
      instanceId: processInstanceId,
    });

    if (!lockedInstance) {
      throw new NotFoundError('Process instance', processInstanceId);
    }

    if (lockedInstance.status !== ProcessStatus.PUBLISHED) {
      throw new ConflictError(
        'Instance is no longer published; refresh and retry',
      );
    }

    if (lockedInstance.currentStateId !== currentStateId) {
      throw new ConflictError(
        'Instance has advanced since selection started; refresh and retry',
      );
    }

    const lockedPhases = await getPhases({
      instance: {
        id: processInstanceId,
        instanceData: lockedInstance.instanceData,
      },
      db: tx,
    });
    const lockedPreviousPhase = getPreviousPhases(
      { phases: lockedPhases },
      currentStateId,
    ).at(-1);
    if (!lockedPreviousPhase) {
      throw new ValidationError(
        'Manual selection is not available for this instance',
      );
    }
    const lockedPreviousPhaseId = lockedPreviousPhase.phaseId;

    const [latestRow] = await tx
      .select({
        id: stateTransitionHistory.id,
        toStateId: stateTransitionHistory.toStateId,
        transitionData: stateTransitionHistory.transitionData,
        triggeredByProfileId: stateTransitionHistory.triggeredByProfileId,
        selectionConfirmedAt: stateTransitionHistory.selectionConfirmedAt,
      })
      .from(stateTransitionHistory)
      .where(eq(stateTransitionHistory.processInstanceId, processInstanceId))
      .orderBy(desc(stateTransitionHistory.transitionedAt))
      .limit(1)
      .for('update');

    if (!latestRow || latestRow.toStateId !== currentStateId) {
      throw new ConflictError(
        'Instance has advanced since selection started; refresh and retry',
      );
    }

    const existingTransitionData =
      (latestRow.transitionData as TransitionData | null | undefined) ?? {};
    const hasManualSelectionStamp = Boolean(
      existingTransitionData.manualSelection,
    );

    if (hasManualSelectionStamp) {
      throw new ConflictError(
        'Manual selection has already been submitted for this phase',
      );
    }

    const attachedRows = await tx
      .select({ proposalId: decisionTransitionProposals.proposalId })
      .from(decisionTransitionProposals)
      .where(eq(decisionTransitionProposals.transitionHistoryId, latestRow.id));

    // Can't overwrite a selection that is already settled.
    if (latestRow.selectionConfirmedAt !== null) {
      throw new ValidationError(
        'Manual selection is not available for this instance',
      );
    }

    const candidateIds = new Set(
      await getProposalIdsForPhase({
        instance: {
          id: processInstanceId,
          instanceData: lockedInstance.instanceData,
          currentStateId: lockedInstance.currentStateId,
        },
        phaseId: lockedPreviousPhaseId,
        db: tx,
      }),
    );
    for (const id of uniqueProposalIds) {
      if (!candidateIds.has(id)) {
        throw new ValidationError(
          `Proposal ${id} is not an eligible manual-selection candidate`,
        );
      }
    }

    const manualSelectionAudit: ManualSelectionAudit = {
      byProfileId,
      at: now,
      ...(composedNotifications
        ? { resultNotifications: composedNotifications }
        : {}),
    };

    const nextTransitionData: TransitionData = {
      ...existingTransitionData,
      manualSelection: manualSelectionAudit,
    };

    // Preserve existing attribution; manualSelection.byProfileId already stamps the confirmer.
    await tx
      .update(stateTransitionHistory)
      .set({
        transitionData: nextTransitionData,
        selectionConfirmedAt: new Date(now),
        ...(latestRow.triggeredByProfileId == null
          ? { triggeredByProfileId: byProfileId }
          : {}),
      })
      .where(eq(stateTransitionHistory.id, latestRow.id));

    // A held transition carries the pipeline's selection; the admin's list
    // replaces it.
    const submittedIds = new Set(uniqueProposalIds);
    const alreadyAttachedIds = new Set(
      attachedRows.map((row) => row.proposalId),
    );
    const removedIds = attachedRows
      .map((row) => row.proposalId)
      .filter((id) => !submittedIds.has(id));
    if (removedIds.length > 0) {
      await tx
        .delete(decisionTransitionProposals)
        .where(
          and(
            eq(decisionTransitionProposals.transitionHistoryId, latestRow.id),
            inArray(decisionTransitionProposals.proposalId, removedIds),
          ),
        );
    }
    await attachProposalsToTransition({
      dbClient: tx,
      processInstanceId,
      transitionHistoryId: latestRow.id,
      proposalIds: uniqueProposalIds.filter(
        (id) => !alreadyAttachedIds.has(id),
      ),
    });

    // Defer review-assignment generation until after the transaction commits:
    // generateReviewAssignments reads the just-attached decisionTransitionProposals
    // rows and writes assignments on the pooled `db` connection, which can't see
    // this transaction's uncommitted writes (mirrors onPhaseAdvanced's ordering).
    const currentPhase = getInstanceCurrentPhase({
      phases: lockedPhases,
      currentStateId,
    });
    if (currentPhase && isReviewPhase(currentPhase)) {
      reviewAssignmentInput = {
        instanceId: processInstanceId,
        fromPhaseId: lockedPreviousPhaseId,
        toPhaseId: currentStateId,
        phases: lockedPhases,
        advanceResult: {
          conflict: false,
          transitionHistoryId: latestRow.id,
          selectedProposalIds: uniqueProposalIds,
          selectionAwaitingApproval: false,
        },
      };
    }

    const publishesResults = isLastPhase(currentStateId, lockedPhases);
    if (!publishesResults && allocatedByProposalId) {
      throw new ValidationError(
        'Amounts are only awarded when confirming the final phase',
      );
    }

    // On the final phase, fold results processing into this transaction so
    // the new result row is atomic with the attachment write.
    let outcome: ProcessResultsOutcome | undefined;
    if (publishesResults) {
      outcome = await processResults({
        processInstanceId,
        tx,
        allocations: allocatedByProposalId,
        instance: {
          id: processInstanceId,
          instanceData: lockedInstance.instanceData,
          currentStateId: lockedInstance.currentStateId,
        },
      });
    }

    previousPhaseId = lockedPreviousPhaseId;
    transitionHistoryId = latestRow.id;
    return outcome;
  });

  // Runs after commit so generateReviewAssignments sees the attached proposals
  // and its writes aren't orphaned if the transaction had rolled back. Failures
  // are logged, not thrown.
  if (reviewAssignmentInput) {
    await runGenerateReviewAssignments(reviewAssignmentInput);
  }

  const processResultId = resultsOutcome?.resultId;
  if (resultsOutcome) {
    waitUntil(
      trackResultsPublished({
        processId: processInstanceId,
        publishedByUserId: user.id,
        path: 'selection_confirmed',
        winnerCount: resultsOutcome.selectedCount,
        isRepublish: resultsOutcome.isRepublish,
      }),
    );
  }

  if (previousPhaseId) {
    sendManualSelectionsConfirmed({
      processInstanceId,
      fromPhaseId: previousPhaseId,
      toPhaseId: currentStateId,
    });

    // Awaited, unlike the send above: publishing is one-shot, so a send
    // dropped when the isolate freezes leaves every author unnotified with no
    // way to retry.
    if (transitionHistoryId && composedNotifications) {
      try {
        await event.send({
          name: Events.decisionResultsNotified.name,
          data: {
            processInstanceId,
            processResultId,
            transitionHistoryId,
            previousPhaseId,
          },
        });
      } catch (err) {
        logger.error('Failed to send decision results notified event', {
          processInstanceId,
          processResultId,
          transitionHistoryId,
          error: err,
        });
      }
    }
  }
}

/** Asserted here, not trusted from the router: this is a public entry point. */
function parseResultNotifications(
  resultNotifications: ResultNotificationMessages,
): ResultNotificationMessages {
  const parsed =
    resultNotificationMessagesSchema.safeParse(resultNotifications);

  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    throw new ValidationError(
      `${String(field ?? 'notification')} message must be between 1 and ${RESULT_NOTIFICATION_MESSAGE_MAX_LENGTH} characters`,
    );
  }

  return parsed.data;
}

/**
 * Asserted here, not trusted from the router: this is a public entry point.
 * Every selected proposal needs exactly one amount, or a winner would publish
 * with no award and nobody would notice.
 */
function parseAllocations({
  allocations,
  proposalIds,
}: {
  allocations: ProposalAllocation[] | undefined;
  proposalIds: string[];
}): Map<string, number> | undefined {
  if (!allocations) {
    return undefined;
  }
  const selected = new Set(proposalIds);
  const allocatedByProposalId = new Map<string, number>();

  for (const allocation of allocations) {
    const { proposalId } = allocation;
    const parsed = proposalAllocationSchema.safeParse(allocation);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.path[0] === 'proposalId'
          ? `Awarded amount names an invalid proposal id: ${proposalId}`
          : `Awarded amount for proposal ${proposalId} must be a number of 0 or more`,
      );
    }
    if (!selected.has(proposalId)) {
      throw new ValidationError(
        `Proposal ${proposalId} has an awarded amount but is not selected`,
      );
    }
    if (allocatedByProposalId.has(proposalId)) {
      throw new ValidationError(
        `Proposal ${proposalId} has more than one awarded amount`,
      );
    }
    allocatedByProposalId.set(proposalId, allocation.amount);
  }

  for (const proposalId of proposalIds) {
    if (!allocatedByProposalId.has(proposalId)) {
      throw new ValidationError(
        `Missing an awarded amount for proposal ${proposalId}`,
      );
    }
  }

  return allocatedByProposalId;
}
