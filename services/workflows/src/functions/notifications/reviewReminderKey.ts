import { deriveIdempotencyKey } from './deriveIdempotencyKey';

// The phase-ending job sends a batch id that is not a UUID, so the key comes
// from a fixed namespace instead of from the batch id.
const REVIEW_REMINDER_NAMESPACE = '3f8a2c1e-9b4d-4e6f-a7c2-5d1e8b9f0a36';

export const getReviewReminderKey = (
  batchId: string,
  reviewerProfileId: string,
) =>
  deriveIdempotencyKey(
    REVIEW_REMINDER_NAMESPACE,
    `${batchId}:${reviewerProfileId}`,
  );
