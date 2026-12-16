import { CommonError } from '@op/common';
import { notFound } from 'next/navigation';

import { refuseDecisionViewer } from './refuseDecisionViewer';

/**
 * Maps a failed decision fetch to its interrupt: 401/403 refuse the viewer,
 * 400/404 are not found. Returns for any other error, which the caller rethrows.
 */
export async function interruptForDecisionError(error: unknown): Promise<void> {
  const cause =
    error instanceof CommonError
      ? error
      : error instanceof Error
        ? error.cause
        : null;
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
