import { type ProcessInstance, ProcessStatus } from '@op/db/schema';

import { ValidationError } from '../../utils';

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

export function isDecisionClosed({
  status,
}: {
  status: ProcessInstance['status'];
}): boolean {
  return (
    status === ProcessStatus.COMPLETED || status === ProcessStatus.CANCELLED
  );
}
