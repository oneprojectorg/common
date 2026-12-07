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

/** Reads the `formSchemaId` key each phase row stores in its data, in phase order; the loader replaces it, so only a raw read sees it. */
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

// TODO: remove when instanceData.phases is dropped.
export const emptyBlobPhases = (instanceId: string) =>
  db
    .update(processInstances)
    .set({
      instanceData: sql`jsonb_set(${processInstances.instanceData}, '{phases}', '[]')`,
    })
    .where(eq(processInstances.id, instanceId));

// Brings an instance's phase rows and their proposal form links, if it has any rows, in line with an edited instanceData.phases.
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
    const rows = await reconcilePhases({
      tx,
      processInstanceId: instanceId,
      existing,
      phases: target,
    });
    // reconcilePhases never changes the form of a stored row, so the test sets each row's link here.
    for (const { id, data } of rows) {
      await tx
        .delete(processPhaseFormSchemas)
        .where(
          and(
            eq(processPhaseFormSchemas.processPhaseId, id),
            eq(
              processPhaseFormSchemas.type,
              ProcessPhaseFormSchemaType.PROPOSAL,
            ),
          ),
        );
      if (data.formSchemaId !== undefined) {
        await tx.insert(processPhaseFormSchemas).values({
          processPhaseId: id,
          formSchemaId: data.formSchemaId,
          type: ProcessPhaseFormSchemaType.PROPOSAL,
        });
      }
    }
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
