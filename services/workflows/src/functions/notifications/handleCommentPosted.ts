import { postCommentPostedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { commentPosted } = Events;

export const handleCommentPosted = inngest.createFunction(
  { id: 'handleCommentPosted' },
  { event: commentPosted.name },
  async ({ event, step }) => {
    const payload = commentPosted.schema.parse(event.data);

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('comment/posted event has no id; skipping', {
        postId: payload.postId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: postCommentPostedVerb,
      payload,
      idempotencyKey,
    });

    if (!result.notified) {
      return { message: result.message };
    }

    return { message: `${result.inserted} reply notification(s) recorded` };
  },
);
