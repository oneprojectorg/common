import {
  projectStewardAcceptedVerb,
  projectStewardDeclinedVerb,
} from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { projectStewardAccepted, projectStewardDeclined } = Events;

export const handleProjectStewardAccepted = inngest.createFunction(
  { id: 'handleProjectStewardAccepted' },
  { event: projectStewardAccepted.name },
  async ({ event, step }) => {
    const payload = projectStewardAccepted.schema.parse(event.data);

    if (!event.id) {
      logger.error('projectSteward/accepted event has no id; skipping', {
        stewardLinkId: payload.stewardLinkId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: projectStewardAcceptedVerb,
      payload,
      idempotencyKey: event.id,
    });

    return result.notified
      ? {
          message: `${result.inserted} steward accept notification(s) recorded`,
        }
      : { message: result.message };
  },
);

export const handleProjectStewardDeclined = inngest.createFunction(
  { id: 'handleProjectStewardDeclined' },
  { event: projectStewardDeclined.name },
  async ({ event, step }) => {
    const payload = projectStewardDeclined.schema.parse(event.data);

    if (!event.id) {
      logger.error('projectSteward/declined event has no id; skipping', {
        stewardLinkId: payload.stewardLinkId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: projectStewardDeclinedVerb,
      payload,
      idempotencyKey: event.id,
    });

    return result.notified
      ? {
          message: `${result.inserted} steward decline notification(s) recorded`,
        }
      : { message: result.message };
  },
);
