import { trackResultsPublished } from '@op/analytics';
import { logger } from '@op/logging';
import { waitUntil } from '@vercel/functions';

/**
 * Sends `results_published` without holding up the caller or letting an
 * analytics failure reach it. Call it only after the results row has
 * committed.
 */
export function scheduleResultsPublished(
  input: Parameters<typeof trackResultsPublished>[0],
): void {
  try {
    waitUntil(trackResultsPublished(input));
  } catch (error) {
    // waitUntil throws synchronously when it does not get a promise. Swallow
    // it so analytics never fails a publish that already committed.
    logger.error('Failed to schedule results published tracking', {
      processId: input.processId,
      error,
    });
  }
}
