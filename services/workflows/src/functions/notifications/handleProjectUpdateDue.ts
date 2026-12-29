import {
  getProjectUpdateDueIdempotencyKey,
  projectUpdateDueVerb,
} from '@op/common';
import { Events, inngest } from '@op/events';

import { runVerbPipeline } from './runVerbPipeline';

const { projectUpdateDue } = Events;

export const handleProjectUpdateDue = inngest.createFunction(
  {
    id: 'handleProjectUpdateDue',
    idempotency: 'event.data.projectId + "-" + event.data.dueOn',
  },
  { event: projectUpdateDue.name },
  async ({ event, step }) => {
    const payload = projectUpdateDue.schema.parse(event.data);

    const result = await runVerbPipeline({
      step,
      definition: projectUpdateDueVerb,
      payload,
      idempotencyKey: getProjectUpdateDueIdempotencyKey(payload),
    });

    if (!result.notified) {
      return { message: result.message };
    }

    return {
      message: `${result.inserted} project update reminder(s) recorded`,
    };
  },
);
