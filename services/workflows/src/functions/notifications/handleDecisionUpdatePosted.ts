import { decisionUpdatePostedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { decisionUpdatePosted } = Events;

export const handleDecisionUpdatePosted = inngest.createFunction(
  { id: 'handleDecisionUpdatePosted' },
  { event: decisionUpdatePosted.name },
  async ({ event, step }) => {
    const payload = decisionUpdatePosted.schema.parse(event.data);

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('decision/update-posted event has no id; skipping', {
        postId: payload.postId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: decisionUpdatePostedVerb,
      payload,
      idempotencyKey,
    });

    if (!result.notified) {
      return { message: result.message };
    }

    return {
      message: `${result.inserted} decision update notification(s) recorded`,
    };
  },
);
