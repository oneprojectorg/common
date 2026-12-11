import { reviewRevisionRequestedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { reviewRevisionRequested } = Events;

export const handleRevisionRequested = inngest.createFunction(
  { id: 'handleRevisionRequested' },
  { event: reviewRevisionRequested.name },
  async ({ event, step }) => {
    const payload = reviewRevisionRequested.schema.parse(event.data);

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('review/revision-requested event has no id; skipping', {
        revisionRequestId: payload.revisionRequestId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: reviewRevisionRequestedVerb,
      payload,
      idempotencyKey,
    });

    if (!result.notified) {
      return { message: result.message };
    }

    return {
      message: `${result.inserted} revision request notification(s) recorded`,
    };
  },
);
