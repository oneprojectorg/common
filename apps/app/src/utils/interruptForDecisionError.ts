import { CommonError } from '@op/common';
import { notFound } from 'next/navigation';

import { refuseDecisionViewer } from './refuseDecisionViewer';

export async function interruptForDecisionError(error: unknown): Promise<void> {
  const cause = error instanceof CommonError ? error : getCause(error);
  if (!(cause instanceof CommonError)) {
    return;
  }
  if (cause.statusCode === 401 || cause.statusCode === 403) {
    return refuseDecisionViewer();
  }
  if (cause.statusCode === 404 || cause.statusCode === 400) {
    notFound();
  }
}

function getCause(error: unknown) {
  return error instanceof Error ? error.cause : null;
}
