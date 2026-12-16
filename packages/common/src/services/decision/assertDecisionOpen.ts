import { type DbClient, eq } from '@op/db/client';
import {
  type ProcessInstance,
  ProcessStatus,
  processInstances,
} from '@op/db/schema';

import { NotFoundError, ValidationError } from '../../utils';

export function assertDecisionOpen({
  status,
}: {
  status: ProcessInstance['status'];
}): void {
  if (isDecisionClosed({ status })) {
    throw new ValidationError(
      'This decision has ended and no longer accepts votes or proposals',
    );
  }
}

export async function assertDecisionOpenForWrite({
  tx,
  instanceId,
}: {
  tx: DbClient;
  instanceId: string;
}): Promise<void> {
  const [instance] = await tx
    .select({ status: processInstances.status })
    .from(processInstances)
    .where(eq(processInstances.id, instanceId))
    .limit(1)
    .for('share');

  if (!instance) {
    throw new NotFoundError('Process instance', instanceId);
  }

  assertDecisionOpen({ status: instance.status });
}

export function isDecisionClosed({
  status,
}: {
  status: ProcessInstance['status'];
}): boolean {
  return (
    status === ProcessStatus.COMPLETED || status === ProcessStatus.CANCELLED
  );
}
