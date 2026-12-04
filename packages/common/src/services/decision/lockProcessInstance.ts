import { type DbClient, eq } from '@op/db/client';
import { processInstances } from '@op/db/schema';

import { NotFoundError } from '../../utils';

export type LockedProcessInstance = Pick<
  typeof processInstances.$inferSelect,
  | 'currentStateId'
  | 'status'
  | 'instanceData'
  | 'processId'
  | 'nextShortCode'
  | 'description'
  | 'nextExternalBallotNumber'
>;

/**
 * Takes a row-level lock on the instance and returns its phase-relevant
 * columns, or undefined if the row is gone.
 *
 * Every writer that moves an instance between phases (`advancePhase`,
 * `submitManualSelection`, `revertPhase`) takes this lock first and re-reads
 * the state inside it, so concurrent transitions serialize instead of acting
 * on a snapshot that changed underneath them.
 */
export async function lockProcessInstance({
  db,
  instanceId,
}: {
  db: DbClient;
  instanceId: string;
}): Promise<LockedProcessInstance | undefined> {
  const [locked] = await db
    .select({
      currentStateId: processInstances.currentStateId,
      status: processInstances.status,
      instanceData: processInstances.instanceData,
      processId: processInstances.processId,
      nextShortCode: processInstances.nextShortCode,
      description: processInstances.description,
      nextExternalBallotNumber: processInstances.nextExternalBallotNumber,
    })
    .from(processInstances)
    .where(eq(processInstances.id, instanceId))
    .limit(1)
    .for('update');

  return locked;
}

/**
 * {@link lockProcessInstance} for callers that resolved the instance before
 * opening the transaction: a row that is gone by the time the lock runs means
 * it was deleted in between.
 */
export async function lockProcessInstanceOrThrow({
  db,
  instanceId,
}: {
  db: DbClient;
  instanceId: string;
}): Promise<LockedProcessInstance> {
  const locked = await lockProcessInstance({ db, instanceId });

  if (!locked) {
    throw new NotFoundError('Process instance', instanceId);
  }

  return locked;
}
