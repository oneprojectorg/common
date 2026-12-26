import { getStoredTraceCarrier, projectUpdatePostedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { projectUpdatePosted, projectUpdateNotified } = Events;

export const handleProjectUpdatePosted = inngest.createFunction(
  { id: 'handleProjectUpdatePosted' },
  { event: projectUpdatePosted.name },
  async ({ event, step }) => {
    const payload = projectUpdatePosted.schema.parse(event.data);
    const { postId, projectProfileId, authorProfileId, posterAuthUserId } =
      payload;

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('projectUpdate/posted event has no id; skipping', {
        postId,
        projectProfileId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: projectUpdatePostedVerb,
      payload: { postId, projectProfileId, authorProfileId, posterAuthUserId },
      idempotencyKey,
    });

    if (!result.notified) {
      return { message: result.message };
    }

    const traceCarrier = getStoredTraceCarrier(event.data);
    await step.sendEvent('request-email', {
      name: projectUpdateNotified.name,
      data: {
        postId,
        projectProfileId,
        authorProfileId,
        posterAuthUserId,
        ...(traceCarrier ? { _trace: traceCarrier } : {}),
      },
    });

    return {
      message: `${result.inserted} project update notification(s) recorded; email requested`,
    };
  },
);
