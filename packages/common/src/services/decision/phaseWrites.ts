import { type TransactionType, db, eq, sql } from '@op/db/client';
import { ProcessStatus, processInstances, processPhases } from '@op/db/schema';

import { invalidateDecisionInstance } from './decisionCache';
import { attachPhaseRows, getBlobFormSchemas } from './instancePhases';
import {
  type LockedProcessInstance,
  lockProcessInstanceOrThrow,
} from './lockProcessInstance';
import {
  type ProcessPhaseWithProfile,
  assertPhaseRowDates,
  assertPhaseRowInvariants,
  assertStartedPhasesKept,
  listPhases,
  phaseIdOf,
  reconcilePhases,
} from './phaseHelpers';
import { type DevelopPlaceholder, getBlobPhases } from './schemas/instanceData';
import { updateTransitionsForProcess } from './updateTransitionsForProcess';
import { isDecisionComplete } from './utils/decisionCompletion';

type StoredPhases = Pick<
  LockedProcessInstance,
  'status' | 'currentStateId' | 'instanceData' | 'processId'
> & {
  phases: ProcessPhaseWithProfile[];
};

/**
 * Runs a phase endpoint's row write in a transaction under the instance lock,
 * then clears its cache. See {@link writePhasesInTx}.
 */
export const writePhasesWithLock = async <T>({
  processInstanceId,
  write,
}: {
  processInstanceId: string;
  write: (tx: TransactionType, stored: StoredPhases) => Promise<T>;
}): Promise<{ result: T; phases: ProcessPhaseWithProfile[] }> => {
  const written = await db.transaction(async (tx) => {
    const locked = await lockProcessInstanceOrThrow({
      db: tx,
      instanceId: processInstanceId,
    });

    const written = await writePhasesInTx({
      tx,
      processInstanceId,
      locked,
      write,
    });
    await reopenWhenNoLongerComplete({
      tx,
      processInstanceId,
      locked,
      phases: written.phases,
    });

    return written;
  });

  await invalidateDecisionInstance(processInstanceId);

  return written;
};

/**
 * Runs a row write for an instance the caller has locked, checks and
 * renumbers the rows it leaves, keeps a draft on its first phase, and
 * reschedules the transitions of a decision past draft.
 */
export const writePhasesInTx = async <T>({
  tx,
  processInstanceId,
  locked,
  write,
  syncTransitions = true,
  storedStatus = locked.status,
}: {
  tx: TransactionType;
  processInstanceId: string;
  locked: LockedProcessInstance;
  write: (tx: TransactionType, stored: StoredPhases) => Promise<T>;
  // False when the caller syncs transitions itself after the write.
  syncTransitions?: boolean;
  // The status before this save, when `locked` carries the one it leaves.
  storedStatus?: LockedProcessInstance['status'];
}): Promise<{ result: T; phases: ProcessPhaseWithProfile[] }> => {
  const before = await listPhasesForWrite({
    tx,
    processInstanceId,
    instanceData: locked.instanceData,
  });

  const result = await write(tx, {
    phases: before,
    status: locked.status,
    currentStateId: locked.currentStateId,
    instanceData: locked.instanceData,
    processId: locked.processId,
  });

  const listed = await listPhases({ db: tx, processInstanceId });
  assertPhaseRowInvariants({
    rows: listed,
    previousPhaseIds: before.map(phaseIdOf),
    instance: locked,
  });
  assertPhaseRowDates({ rows: listed, previousRows: before });
  const phases = await renumberPhases({
    tx,
    rows: listed,
    previousRowIds: new Set(before.map(({ id }) => id)),
  });
  await keepDraftOnFirstPhase({ tx, processInstanceId, locked, phases });

  if (storedStatus !== ProcessStatus.DRAFT) {
    assertStartedPhasesKept({
      before: before.map(phaseIdOf),
      after: phases.map(phaseIdOf),
      currentStateId: locked.currentStateId,
    });
  }

  if (syncTransitions && locked.status !== ProcessStatus.DRAFT) {
    await updateTransitionsForProcess({
      processInstance: {
        id: processInstanceId,
        instanceData: locked.instanceData,
        currentStateId: locked.currentStateId,
      },
      phases,
      db: tx,
    });
  }

  return { result, phases };
};

/** Sets or, when `developPlaceholder` is absent, clears the field, leaving the rest of `instanceData` as stored. */
export const writeDevelopPlaceholder = async ({
  tx,
  processInstanceId,
  developPlaceholder,
}: {
  tx: TransactionType;
  processInstanceId: string;
  developPlaceholder?: DevelopPlaceholder;
}): Promise<void> => {
  await tx
    .update(processInstances)
    .set({
      instanceData: developPlaceholder
        ? sql`${processInstances.instanceData} || ${JSON.stringify({ developPlaceholder })}::jsonb`
        : sql`${processInstances.instanceData} - 'developPlaceholder'`,
    })
    .where(eq(processInstances.id, processInstanceId));
};

// A draft has not started, so its current phase is whichever phase is first.
const keepDraftOnFirstPhase = async ({
  tx,
  processInstanceId,
  locked,
  phases,
}: {
  tx: TransactionType;
  processInstanceId: string;
  locked: LockedProcessInstance;
  phases: ProcessPhaseWithProfile[];
}) => {
  const [first] = phases;
  const firstPhaseId = first && phaseIdOf(first);
  if (
    locked.status !== ProcessStatus.DRAFT ||
    !firstPhaseId ||
    locked.currentStateId === firstPhaseId
  ) {
    return;
  }

  await tx
    .update(processInstances)
    .set({ currentStateId: firstPhaseId })
    .where(eq(processInstances.id, processInstanceId));
};

const reopenWhenNoLongerComplete = async ({
  tx,
  processInstanceId,
  locked,
  phases,
}: {
  tx: TransactionType;
  processInstanceId: string;
  locked: LockedProcessInstance;
  phases: ProcessPhaseWithProfile[];
}) => {
  if (locked.status !== ProcessStatus.COMPLETED) {
    return;
  }

  const { phases: writtenPhases } = await attachPhaseRows({
    instance: { id: processInstanceId, instanceData: locked.instanceData },
    storedPhases: phases,
    db: tx,
  });
  if (
    isDecisionComplete({
      phases: writtenPhases,
      currentStateId: locked.currentStateId,
      now: new Date().toISOString(),
    })
  ) {
    return;
  }

  await tx
    .update(processInstances)
    .set({
      status: ProcessStatus.PUBLISHED,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(processInstances.id, processInstanceId));
};

// A row added at a taken sortOrder goes before the one already there.
const renumberPhases = async ({
  tx,
  rows,
  previousRowIds,
}: {
  tx: TransactionType;
  rows: ProcessPhaseWithProfile[];
  previousRowIds: ReadonlySet<string>;
}): Promise<ProcessPhaseWithProfile[]> => {
  const isPrevious = (row: ProcessPhaseWithProfile) =>
    Number(previousRowIds.has(row.id));
  const ordered = [...rows].sort(
    (a, b) => a.sortOrder - b.sortOrder || isPrevious(a) - isPrevious(b),
  );

  for (const [sortOrder, row] of ordered.entries()) {
    if (row.sortOrder !== sortOrder) {
      await tx
        .update(processPhases)
        .set({ sortOrder })
        .where(eq(processPhases.id, row.id));
    }
  }

  return ordered.map((row, sortOrder) => ({ ...row, sortOrder }));
};

// TODO: drop the blob conversion when instanceData.phases is dropped.
const listPhasesForWrite = async ({
  tx,
  processInstanceId,
  instanceData,
}: {
  tx: TransactionType;
  processInstanceId: string;
  instanceData: unknown;
}): Promise<ProcessPhaseWithProfile[]> => {
  const phases = await listPhases({ db: tx, processInstanceId });
  if (phases.length > 0) {
    return phases;
  }
  const blobPhases = getBlobPhases({
    instanceData,
    formSchemasById: await getBlobFormSchemas({
      instances: [{ id: processInstanceId, instanceData }],
      db: tx,
    }),
  });
  if (blobPhases.length === 0) {
    return phases;
  }

  return reconcilePhases({
    tx,
    processInstanceId,
    existing: [],
    phases: blobPhases,
  });
};
