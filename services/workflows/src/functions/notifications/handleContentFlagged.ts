import { contentFlaggedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { contentFlagged } = Events;

export const handleContentFlagged = inngest.createFunction(
  { id: 'handleContentFlagged' },
  { event: contentFlagged.name },
  async ({ event, step }) => {
    const payload = contentFlagged.schema.parse(event.data);

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('content/flagged event has no id; skipping', {
        moderationFlagId: payload.moderationFlagId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: contentFlaggedVerb,
      payload,
      idempotencyKey,
    });

    if (!result.notified) {
      return { message: result.message };
    }

    return {
      message: `${result.inserted} content flagged notification(s) recorded`,
    };
  },
);
