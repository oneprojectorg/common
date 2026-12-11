import { type DbClient, and, eq, isNull } from '@op/db/client';
import {
  type Proposal,
  ProcessStatus,
  decisionProcessTransitions,
  processInstances,
  stateTransitionHistory,
} from '@op/db/schema';
import { Events } from '@op/events';
import { amountUnitSchema } from '@op/types/amountUnit';

import { ConflictError } from '../../utils';
import { writeOutboxEvent } from '../notifications/writeOutboxEvent';
import { attachProposalsToTransition } from './attachProposalsToTransition';
import { getPhaseProposalCosts } from './getPhaseProposalCosts';
import { getProposalsForPhase } from './getProposalsForPhase';
import { type InstanceWithPhases, getPhases } from './instancePhases';
import type {
  SelectionCount,
  SelectionCountRow,
} from './schemas/selectionCount';
import type { TransitionData } from './schemas/transitionData';
import {
  aggregateProposalMetrics,
  executeSelectionPipeline,
} from './selectionPipeline';
import {
  getPipelineMetadata,
  getSelectionMetadata,
  readNumber,
} from './selectionPipeline/getPipelineMetadata';
import type {
  ExecutionContext,
  VoteAggregation,
} from './selectionPipeline/types';
import { usesBudgetBlock } from './selectionPipeline/usesBudgetBlock';
import { needsSelectionApproval } from './utils/phaseSettings';

export interface AdvancePhaseInput {
  db: DbClient;
  /** Pre-loaded instance row. State writes use optimistic locks; the departing phase is re-read under the lock. */
  instance: InstanceWithPhases<{ id: string }>;
  fromPhaseId: string;
  toPhaseId: string;
  /** Null for cron / system-triggered transitions. */
  triggeredByProfileId: string | null;
  transitionData?: TransitionData;
  /** Shared timestamp for all writes. Defaults to now. */
  now?: string;
}

export type AdvancePhaseResult =
  | {
      /** The optimistic lock failed — another writer already advanced. Nothing was written. */
      conflict: true;
      /** The phase the locked row was on; null when the row was gone or not published. */
      currentStateId: string | null;
    }
  | {
      conflict: false;
      transitionHistoryId: string;
      selectedProposalIds: string[];
      /** The attached proposals stay out of the phase until an admin confirms them. */
      selectionAwaitingApproval: boolean;
      /** The phases as read under the lock; post-advance work uses these, not the caller's snapshot. */
      phases: Awaited<ReturnType<typeof getPhases>>;
    };

/**
 * Atomically advance a decision instance from one phase to the next.
 *
 * Does NOT validate authorization or decide which phase comes next — callers
 * handle those concerns. All writes go through the provided transaction.
 *
 * Steps:
 * 1. Run the departing phase's selection pipeline (if any) to filter proposals.
 * 2. Update currentStateId under an optimistic lock
 *    (currentStateId = fromPhaseId AND status = PUBLISHED).
 * 3. Mark any pending scheduled transition for the departing phase complete.
 * 4. Insert a stateTransitionHistory row, held for approval when the
 *    departing phase's advancement rule says so.
 * 5. Persist selected proposals into decisionTransitionProposals.
 *
 * Returns { conflict: true } if the lock fails (concurrent advance or status change).
 */
export async function advancePhase(
  input: AdvancePhaseInput,
): Promise<AdvancePhaseResult> {
  const {
    db,
    instance,
    fromPhaseId,
    toPhaseId,
    triggeredByProfileId,
    transitionData = {},
    now = new Date().toISOString(),
  } = input;
  const instanceId = instance.id;

  // Lock the instance row so a concurrent submitManualSelection can't
  // attach proposals to the inbound transition while we're advancing out.
  const [lockedInstance] = await db
    .select({
      currentStateId: processInstances.currentStateId,
      status: processInstances.status,
      instanceData: processInstances.instanceData,
      processId: processInstances.processId,
    })
    .from(processInstances)
    .where(eq(processInstances.id, instanceId))
    .limit(1)
    .for('update');

  if (
    !lockedInstance ||
    lockedInstance.currentStateId !== fromPhaseId ||
    lockedInstance.status !== ProcessStatus.PUBLISHED
  ) {
    return {
      conflict: true,
      currentStateId:
        lockedInstance?.status === ProcessStatus.PUBLISHED
          ? lockedInstance.currentStateId
          : null,
    };
  }

  await assertInboundSelectionApproved({
    db,
    instanceId,
    phaseId: fromPhaseId,
  });

  // The caller's snapshot may predate a settings or pipeline edit; re-read the phase under the lock.
  const lockedPhases = await getPhases({
    db,
    instance: { id: instanceId, instanceData: lockedInstance.instanceData },
  });
  const lockedDepartingPhase = lockedPhases.find(
    (phase) => phase.phaseId === fromPhaseId,
  );

  if (!lockedDepartingPhase) {
    throw new Error(
      `Phase ${fromPhaseId} not found in phases for instance ${instanceId}`,
    );
  }

  const selectionPipeline = lockedDepartingPhase.selectionPipeline;

  const allProposals = await getProposalsForPhase({
    instanceId,
    db,
  });

  // Default to pass-none; phases opt into pass-all via an empty-blocks pipeline.
  let selectedProposalIds: string[] = [];
  let selectedMetadata = new Map<string, Record<string, unknown>>();
  let selectionCount: SelectionCount | undefined;

  if (selectionPipeline) {
    const [proposalMetrics, proposalCosts] = await Promise.all([
      aggregateProposalMetrics(allProposals, db),
      usesBudgetBlock(selectionPipeline.blocks)
        ? getPhaseProposalCosts({
            instanceData: lockedInstance.instanceData,
            processId: lockedInstance.processId,
            phase: lockedDepartingPhase,
            proposals: allProposals,
          })
        : undefined,
    ]);
    const context: ExecutionContext = {
      proposals: allProposals,
      voteData: proposalMetrics,
      proposalCosts,
      variables: lockedDepartingPhase.settings ?? {},
      outputs: {},
    };
    const selected = await executeSelectionPipeline(selectionPipeline, context);
    selectedProposalIds = selected.map((p) => p.id);
    selectedMetadata = getSelectionMetadata({
      selected,
      isPlacedByBudget: context.walked !== undefined,
    });
    selectionCount = context.walked && {
      rows: toSelectionCountRows({
        walked: context.walked,
        selectedIds: new Set(selectedProposalIds),
        voteData: proposalMetrics,
      }),
    };
  }

  // An empty selection has nothing to approve; holding it would block the phase
  // until a confirmation that cannot be submitted.
  const selectionAwaitingApproval =
    selectionPipeline !== undefined &&
    selectedProposalIds.length > 0 &&
    needsSelectionApproval(lockedDepartingPhase);
  // A selection that needs no approval is settled as it is made, empty or not;
  // any other waits for an admin.
  const selectionConfirmedAt =
    selectionPipeline !== undefined &&
    !needsSelectionApproval(lockedDepartingPhase)
      ? new Date(now)
      : null;

  // Optimistic lock: only succeeds if currentStateId still matches fromPhaseId.
  const updated = await db
    .update(processInstances)
    .set({
      currentStateId: toPhaseId,
      updatedAt: now,
    })
    .where(
      and(
        eq(processInstances.id, instanceId),
        eq(processInstances.currentStateId, fromPhaseId),
        eq(processInstances.status, ProcessStatus.PUBLISHED),
      ),
    )
    .returning({ id: processInstances.id });

  if (updated.length === 0) {
    return { conflict: true, currentStateId: null };
  }

  await db
    .update(decisionProcessTransitions)
    .set({ completedAt: now })
    .where(
      and(
        eq(decisionProcessTransitions.processInstanceId, instanceId),
        eq(decisionProcessTransitions.fromStateId, fromPhaseId),
        isNull(decisionProcessTransitions.completedAt),
      ),
    );

  const [insertedTransition] = await db
    .insert(stateTransitionHistory)
    .values({
      processInstanceId: instanceId,
      fromStateId: fromPhaseId,
      toStateId: toPhaseId,
      transitionData: {
        ...transitionData,
        ...(selectionCount && { selectionCount }),
      },
      triggeredByProfileId,
      selectionConfirmedAt,
    })
    .returning({ id: stateTransitionHistory.id });

  if (!insertedTransition) {
    throw new Error(
      `stateTransitionHistory insert returned no ID for instance ${instanceId}`,
    );
  }

  await attachProposalsToTransition({
    dbClient: db,
    processInstanceId: instanceId,
    transitionHistoryId: insertedTransition.id,
    proposalIds: selectedProposalIds,
    metadata: selectedMetadata,
  });

  // A held selection is announced when an admin confirms it.
  if (!selectionAwaitingApproval) {
    await writeOutboxEvent({
      eventName: Events.phaseTransitioned.name,
      payload: {
        processInstanceId: instanceId,
        fromPhaseId,
        toPhaseId,
        transitionHistoryId: insertedTransition.id,
      },
      db,
    });
  }

  return {
    conflict: false,
    transitionHistoryId: insertedTransition.id,
    selectedProposalIds,
    selectionAwaitingApproval,
    phases: lockedPhases,
  };
}

function toSelectionCountRows({
  walked,
  selectedIds,
  voteData,
}: {
  walked: Proposal[];
  selectedIds: ReadonlySet<string>;
  voteData: Record<string, VoteAggregation>;
}): SelectionCountRow[] {
  return walked.map((proposal, index) => {
    const metadata = getPipelineMetadata(proposal);
    const votes = voteData[proposal.id];
    const unit = amountUnitSchema.safeParse(metadata.unit);

    return {
      proposalId: proposal.id,
      position: readNumber(metadata.position) ?? index + 1,
      rankPoints: readNumber(metadata.rankPoints),
      voteCount: votes?.voteCount ?? 0,
      firstRankCount: votes?.rankCounts[1] ?? 0,
      cost: readNumber(metadata.cost) ?? 0,
      budgetAvailable: readNumber(metadata.budgetAvailable) ?? 0,
      ...(unit.success && { unit: unit.data }),
      isSelected: selectedIds.has(proposal.id),
    };
  });
}

/**
 * A held selection blocks the next advance: a scheduled transition would
 * otherwise move on while the phase's attachments are still unconfirmed.
 */
async function assertInboundSelectionApproved({
  db,
  instanceId,
  phaseId,
}: {
  db: DbClient;
  instanceId: string;
  phaseId: string;
}): Promise<void> {
  const inbound = await db.query.stateTransitionHistory.findFirst({
    where: { processInstanceId: instanceId, toStateId: phaseId },
    orderBy: { transitionedAt: 'desc' },
    columns: { selectionConfirmedAt: true },
    with: {
      transitionProposals: { columns: { proposalId: true }, limit: 1 },
    },
  });

  // Held: picks attached but not confirmed. A transition waiting for a manual
  // selection has nothing attached and does not block.
  if (
    inbound?.selectionConfirmedAt === null &&
    inbound.transitionProposals.length > 0
  ) {
    throw new SelectionAwaitingApprovalError();
  }
}

/** The phase's inbound selection is held, so it cannot be left yet. */
export class SelectionAwaitingApprovalError extends ConflictError {
  constructor() {
    super(
      'The selection into this phase awaits approval. Confirm it before advancing.',
    );
  }
}
