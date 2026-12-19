import { projectStewardAskedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { projectStewardAsked } = Events;

export const handleProjectStewardAsked = inngest.createFunction(
  { id: 'handleProjectStewardAsked' },
  { event: projectStewardAsked.name },
  async ({ event, step }) => {
    const payload = projectStewardAsked.schema.parse(event.data);

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('projectSteward/asked event has no id; skipping', {
        projectProfileId: payload.projectProfileId,
        stewardProfileId: payload.stewardProfileId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: projectStewardAskedVerb,
      payload: {
        projectProfileId: payload.projectProfileId,
        stewardProfileId: payload.stewardProfileId,
        actorAuthUserId: payload.actorAuthUserId,
      },
      idempotencyKey,
    });

    if (!result.notified) {
      return { message: result.message };
    }

    return {
      message: `${result.inserted} steward ask notification(s) recorded`,
    };
  },
);
