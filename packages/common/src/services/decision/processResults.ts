import { type DbClient, count, db, eq } from '@op/db/client';
import {
  decisionProcessResultSelections,
  decisionProcessResults,
  decisionsVoteSubmissions,
  processInstances,
} from '@op/db/schema';
import { logger } from '@op/logging';

import { CommonError, NotFoundError } from '../../utils';
import { getInboundSelection } from './getInboundSelection';
import {
  type PhaseScopedInstance,
  getProposalIdsForPhase,
} from './getProposalsForPhase';

/**
 * Persist the proposals attached to the current phase as the decision's
 * selections. Append-only: each run inserts a new `decision_process_results`
 * row; readers pick the latest by `executedAt`. Pass `tx` to run inline in a
 * caller's transaction; otherwise this manages its own and stamps a failure
 * row on uncaught errors. Pass `instance` when the caller already loaded the
 * row (e.g. inside a locking tx) to skip a redundant fetch.
 *
 * Pass `allocations` (proposal id → awarded amount) to stamp `allocated` on
 * the selection rows; rows without an entry stay `null`.
 *
 * Returns the id of the row it wrote (`revertPhase` can retire "the latest
 * successful one" out from under a caller that re-resolves it), how many
 * proposals it selected, and whether live results already existed.
 */
export interface ProcessResultsOutcome {
  resultId: string;
  selectedCount: number;
  /** Live results already existed, so this run replaced them. */
  isRepublish: boolean;
}

export async function processResults({
  processInstanceId,
  tx,
  instance,
  allocations,
  proposalIds,
}: {
  processInstanceId: string;
  tx?: DbClient;
  instance?: PhaseScopedInstance;
  allocations?: ReadonlyMap<string, number>;
  /** The winners, when the caller settled them; otherwise the phase's members. */
  proposalIds?: readonly string[];
}): Promise<ProcessResultsOutcome> {
  if (tx) {
    return runProcessResults({
      tx,
      processInstanceId,
      preloadedInstance: instance,
      allocations,
      proposalIds,
    });
  }

  try {
    return await db.transaction(async (newTx) =>
      runProcessResults({
        tx: newTx,
        processInstanceId,
        preloadedInstance: instance,
        allocations,
        proposalIds,
      }),
    );
  } catch (error) {
    logger.error('Error processing results', { error });
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error';

    try {
      const voterCount = await fetchVoterCount({ db, processInstanceId });
      await db.transaction(async (failureTx) =>
        writeResultRow({
          tx: failureTx,
          processInstanceId,
          errorMessage,
          selectedProposalIds: [],
          voterCount,
        }),
      );
    } catch (insertError) {
      logger.error('Failed to store error in database', { error: insertError });
    }

    throw new CommonError(`Failed to process results: ${errorMessage}`);
  }
}

async function runProcessResults({
  tx,
  processInstanceId,
  preloadedInstance,
  allocations,
  proposalIds,
}: {
  tx: DbClient;
  processInstanceId: string;
  preloadedInstance?: PhaseScopedInstance;
  allocations?: ReadonlyMap<string, number>;
  proposalIds?: readonly string[];
}): Promise<ProcessResultsOutcome> {
  const resolvedInstance =
    preloadedInstance ??
    (await loadPhaseScopedInstance({ db: tx, processInstanceId }));

  if (!resolvedInstance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  const [selectedProposalIds, voterCount, inboundSelection, liveResult] =
    await Promise.all([
      proposalIds
        ? [...proposalIds]
        : getProposalIdsForPhase({ instance: resolvedInstance, db: tx }),
      fetchVoterCount({ db: tx, processInstanceId }),
      getInboundSelection({
        processInstanceId,
        phaseId: resolvedInstance.currentStateId,
        db: tx,
      }),
      tx.query.decisionProcessResults.findFirst({
        where: { processInstanceId, success: true },
        columns: { id: true },
      }),
    ]);

  const resultId = await writeResultRow({
    tx,
    processInstanceId,
    errorMessage: null,
    selectedProposalIds,
    voterCount,
    allocations,
    positions: new Map(
      selectedProposalIds.flatMap((id) => {
        const position = inboundSelection?.outcomes.get(id)?.position;
        return typeof position === 'number' ? [[id, position]] : [];
      }),
    ),
  });

  return {
    resultId,
    selectedCount: selectedProposalIds.length,
    isRepublish: liveResult !== undefined,
  };
}

async function loadPhaseScopedInstance({
  db,
  processInstanceId,
}: {
  db: DbClient;
  processInstanceId: string;
}): Promise<PhaseScopedInstance | undefined> {
  const [row] = await db
    .select({
      id: processInstances.id,
      instanceData: processInstances.instanceData,
      currentStateId: processInstances.currentStateId,
    })
    .from(processInstances)
    .where(eq(processInstances.id, processInstanceId))
    .limit(1);
  return row;
}

async function fetchVoterCount({
  db,
  processInstanceId,
}: {
  db: DbClient;
  processInstanceId: string;
}): Promise<number> {
  const rows = await db
    .select({ count: count() })
    .from(decisionsVoteSubmissions)
    .where(eq(decisionsVoteSubmissions.processInstanceId, processInstanceId));
  return rows[0]?.count ?? 0;
}

async function writeResultRow({
  tx,
  processInstanceId,
  errorMessage,
  selectedProposalIds,
  voterCount,
  allocations,
  positions = new Map(),
}: {
  tx: DbClient;
  processInstanceId: string;
  errorMessage: string | null;
  selectedProposalIds: string[];
  voterCount: number;
  allocations?: ReadonlyMap<string, number>;
  /** Each proposal's place in the selection pipeline's order, where it has one. */
  positions?: ReadonlyMap<string, number>;
}): Promise<string> {
  // No pipeline order means one shared rank. Under one, a proposal the admin
  // added has no place and sorts after those that do.
  const hasPipelineOrder = positions.size > 0;

  const [row] = await tx
    .insert(decisionProcessResults)
    .values({
      processInstanceId,
      success: errorMessage === null,
      errorMessage,
      selectedCount: selectedProposalIds.length,
      voterCount,
      pipelineConfig: null,
    })
    .returning({ id: decisionProcessResults.id });

  if (!row) {
    throw new CommonError('Failed to insert process result record');
  }

  if (selectedProposalIds.length > 0) {
    await tx.insert(decisionProcessResultSelections).values(
      selectedProposalIds.map((proposalId) => {
        const amount = allocations?.get(proposalId);
        return {
          processResultId: row.id,
          proposalId,
          selectionRank: hasPipelineOrder
            ? (positions.get(proposalId) ?? null)
            : 0,
          // numeric column: drizzle takes it as a string to keep precision.
          allocated: amount === undefined ? null : String(amount),
        };
      }),
    );
  }

  return row.id;
}
