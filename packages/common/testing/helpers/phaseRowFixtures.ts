import { db } from '@op/db/client';
import {
  ProcessPhaseFormSchemaType,
  processInstances,
  processPhaseFormSchemas,
  processPhases,
} from '@op/db/schema';
import { and, eq, sql } from 'drizzle-orm';

import { getInstancePhases } from '../../src';
import {
  listPhases,
  reconcilePhases,
} from '../../src/services/decision/phaseHelpers';

export const loadPhaseRows = (processInstanceId: string) =>
  listPhases({ db, processInstanceId });

/** Reads the `formSchemaId` key each phase row stores in its data, in phase order; readers drop the key, so only a raw read sees it. */
export const loadStoredPhaseFormKeys = async (
  processInstanceId: string,
): Promise<(string | null)[]> => {
  const rows = await db
    .select({
      formSchemaId: sql<
        string | null
      >`${processPhases.data} ->> 'formSchemaId'`,
    })
    .from(processPhases)
    .where(eq(processPhases.processInstanceId, processInstanceId))
    .orderBy(processPhases.sortOrder);
  return rows.map(({ formSchemaId }) => formSchemaId);
};

/** Replaces the proposal form link of a phase row. */
export const setPhaseProposalForm = ({
  processPhaseId,
  formSchemaId,
}: {
  processPhaseId: string;
  formSchemaId: string;
}): Promise<void> =>
  replacePhaseFormLink({
    processPhaseId,
    formSchemaId,
    type: ProcessPhaseFormSchemaType.PROPOSAL,
  });

/** Replaces the rubric (`review`) form link of a phase row. */
export const setPhaseReviewForm = ({
  processPhaseId,
  formSchemaId,
}: {
  processPhaseId: string;
  formSchemaId: string;
}): Promise<void> =>
  replacePhaseFormLink({
    processPhaseId,
    formSchemaId,
    type: ProcessPhaseFormSchemaType.REVIEW,
  });

const replacePhaseFormLink = async ({
  processPhaseId,
  formSchemaId,
  type,
}: {
  processPhaseId: string;
  formSchemaId: string;
  type: ProcessPhaseFormSchemaType;
}): Promise<void> => {
  await db.transaction(async (tx) => {
    await tx
      .delete(processPhaseFormSchemas)
      .where(
        and(
          eq(processPhaseFormSchemas.processPhaseId, processPhaseId),
          eq(processPhaseFormSchemas.type, type),
        ),
      );
    await tx
      .insert(processPhaseFormSchemas)
      .values({ processPhaseId, formSchemaId, type });
  });
};

// TODO: remove when instanceData.phases is dropped.
export const emptyBlobPhases = (instanceId: string) =>
  db
    .update(processInstances)
    .set({
      instanceData: sql`jsonb_set(${processInstances.instanceData}, '{phases}', '[]')`,
    })
    .where(eq(processInstances.id, instanceId));

// Brings an instance's phase rows, if it has any, in line with an edited instanceData.phases.
// Pass `phases` when the caller just wrote them; otherwise they are read back.
export const syncPhaseRows = async (
  instanceId: string,
  phases?: readonly unknown[],
): Promise<void> => {
  const target =
    phases === undefined
      ? await readBlobPhases(instanceId)
      : getInstancePhases({ phases });

  await db.transaction(async (tx) => {
    const existing = await listPhases({
      db: tx,
      processInstanceId: instanceId,
    });
    if (existing.length === 0) {
      return;
    }
    await reconcilePhases({
      tx,
      processInstanceId: instanceId,
      existing,
      phases: target,
    });
  });
};

const readBlobPhases = async (instanceId: string) => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: { instanceData: true },
  });
  if (!instance) {
    throw new Error(`Instance ${instanceId} not found`);
  }
  return getInstancePhases(instance.instanceData);
};
