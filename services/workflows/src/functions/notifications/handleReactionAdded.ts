import { postReactionAddedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { postReactionAdded } = Events;

export const handleReactionAdded = inngest.createFunction(
  { id: 'handleReactionAdded' },
  { event: postReactionAdded.name },
  async ({ event, step }) => {
    const payload = postReactionAdded.schema.parse(event.data);

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('post/reaction-added event has no id; skipping', {
        postId: payload.postId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: postReactionAddedVerb,
      payload,
      idempotencyKey,
    });

    if (!result.notified) {
      return { message: result.message };
    }

    return { message: `${result.inserted} reaction notification(s) recorded` };
  },
);
