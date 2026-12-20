import { projectArchivedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { projectArchived } = Events;

export const handleProjectArchived = inngest.createFunction(
  { id: 'handleProjectArchived' },
  { event: projectArchived.name },
  async ({ event, step }) => {
    const payload = projectArchived.schema.parse(event.data);

    if (!event.id) {
      logger.error('project/archived event has no id; skipping', {
        statusUpdateId: payload.statusUpdateId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: projectArchivedVerb,
      payload,
      idempotencyKey: event.id,
    });

    return result.notified
      ? {
          message: `${result.inserted} project archive notification(s) recorded`,
        }
      : { message: result.message };
  },
);
