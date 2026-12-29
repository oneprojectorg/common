import { type DbClient, type TransactionType, db, eq } from '@op/db/client';
import { processInstances } from '@op/db/schema';

import {
  parseStoredProjectPhases,
  resolveProjectPhases,
} from './projectPhases';
import type { ProjectPhaseStatus } from './schemas';

/**
 * The phases of a project: its process's list, or the default list when the
 * process has none or the project is from scratch.
 */
export const getProjectPhases = async ({
  db: client = db,
  processInstanceId,
}: {
  db?: DbClient;
  processInstanceId: string | null;
}): Promise<ProjectPhaseStatus[]> => {
  if (!processInstanceId) {
    return resolveProjectPhases(null);
  }

  const instance = await client.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: { instanceData: true },
  });

  return resolveProjectPhases(
    parseStoredProjectPhases(instance?.instanceData ?? null),
  );
};

/**
 * {@link getProjectPhases} under a share lock on the process, so the list
 * cannot lose a phase until the transaction that reads it commits.
 */
export const lockProjectPhases = async ({
  tx,
  processInstanceId,
}: {
  tx: TransactionType;
  processInstanceId: string | null;
}): Promise<ProjectPhaseStatus[]> => {
  if (!processInstanceId) {
    return resolveProjectPhases(null);
  }

  const [instance] = await tx
    .select({ instanceData: processInstances.instanceData })
    .from(processInstances)
    .where(eq(processInstances.id, processInstanceId))
    .limit(1)
    .for('share');

  return resolveProjectPhases(
    parseStoredProjectPhases(instance?.instanceData ?? null),
  );
};
