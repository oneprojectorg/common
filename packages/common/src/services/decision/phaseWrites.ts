import { type TransactionType, db, eq, sql } from '@op/db/client';
import { ProcessStatus, processInstances, processPhases } from '@op/db/schema';

import { invalidateDecisionInstance } from './decisionCache';
import {
  type LockedProcessInstance,
  lockProcessInstanceOrThrow,
} from './lockProcessInstance';
import {
  type ProcessPhaseWithProfile,
  assertPhaseRowInvariants,
  assertStartedPhasesKept,
  listPhases,
  phaseIdOf,
  reconcilePhases,
} from './phaseHelpers';
import {
  type DevelopPlaceholder,
  developPlaceholderSchema,
  getInstancePhases,
} from './schemas/instanceData';
import { updateTransitionsForProcess } from './updateTransitionsForProcess';

type StoredPhases = Pick<LockedProcessInstance, 'status' | 'currentStateId'> & {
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

    return writePhasesInTx({ tx, processInstanceId, locked, write });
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
}): Promise<{
  result: T;
  phases: ProcessPhaseWithProfile[];
  /** The develop placeholder the instance keeps after the write. */
  developPlaceholder?: DevelopPlaceholder;
}> => {
  const before = await listPhasesForWrite({
    tx,
    processInstanceId,
    instanceData: locked.instanceData,
  });

  const result = await write(tx, {
    phases: before,
    status: locked.status,
    currentStateId: locked.currentStateId,
  });

  const listed = await listPhases({ db: tx, processInstanceId });
  assertPhaseRowInvariants({
    rows: listed,
    previousPhaseIds: before.map(phaseIdOf),
    instance: locked,
  });
  const phases = await renumberPhases({
    tx,
    rows: listed,
    previousRowIds: new Set(before.map(({ id }) => id)),
  });
  await keepDraftOnFirstPhase({ tx, processInstanceId, locked, phases });
  const developPlaceholder = await keepDevelopPlaceholderAnchored({
    tx,
    processInstanceId,
    locked,
    beforePhaseIds: before.map(phaseIdOf),
    afterPhaseIds: phases.map(phaseIdOf),
  });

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

  return { result, phases, developPlaceholder };
};

// A removed anchor phase moves the placeholder to the next phase that survives the write.
const keepDevelopPlaceholderAnchored = async ({
  tx,
  processInstanceId,
  locked,
  beforePhaseIds,
  afterPhaseIds,
}: {
  tx: TransactionType;
  processInstanceId: string;
  locked: LockedProcessInstance;
  beforePhaseIds: string[];
  afterPhaseIds: string[];
}): Promise<DevelopPlaceholder | undefined> => {
  const stored = getStoredDevelopPlaceholder(locked.instanceData);
  const after = new Set(afterPhaseIds);
  const removedIndex = stored
    ? beforePhaseIds.indexOf(stored.beforePhaseId)
    : -1;
  if (!stored || removedIndex === -1 || after.has(stored.beforePhaseId)) {
    return stored;
  }

  const nextPhaseId = beforePhaseIds
    .slice(removedIndex + 1)
    .find((phaseId) => after.has(phaseId));
  const developPlaceholder = nextPhaseId
    ? { beforePhaseId: nextPhaseId }
    : undefined;

  await tx
    .update(processInstances)
    .set({
      instanceData: developPlaceholder
        ? sql`${processInstances.instanceData} || ${JSON.stringify({ developPlaceholder })}::jsonb`
        : sql`${processInstances.instanceData} - 'developPlaceholder'`,
    })
    .where(eq(processInstances.id, processInstanceId));

  return developPlaceholder;
};

const getStoredDevelopPlaceholder = (
  instanceData: unknown,
): DevelopPlaceholder | undefined => {
  if (
    instanceData === null ||
    typeof instanceData !== 'object' ||
    !('developPlaceholder' in instanceData)
  ) {
    return undefined;
  }

  const parsed = developPlaceholderSchema.safeParse(
    instanceData.developPlaceholder,
  );

  return parsed.success ? parsed.data : undefined;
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
  const blobPhases = getInstancePhases(instanceData);
  if (phases.length > 0 || blobPhases.length === 0) {
    return phases;
  }

  return reconcilePhases({
    tx,
    processInstanceId,
    existing: [],
    phases: blobPhases,
  });
};
