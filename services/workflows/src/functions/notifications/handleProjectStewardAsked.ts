import { getStoredTraceCarrier, projectStewardAskedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { projectStewardAsked, projectStewardAskNotified } = Events;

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

    const traceCarrier = getStoredTraceCarrier(event.data);
    await step.sendEvent('request-email', {
      name: projectStewardAskNotified.name,
      data: {
        projectProfileId: payload.projectProfileId,
        stewardProfileId: payload.stewardProfileId,
        actorAuthUserId: payload.actorAuthUserId,
        askEventId: idempotencyKey,
        ...(traceCarrier ? { _trace: traceCarrier } : {}),
      },
    });

    return {
      message: `${result.inserted} steward ask notification(s) recorded; email requested`,
    };
  },
);
