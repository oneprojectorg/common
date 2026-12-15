import { decisionJoinedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { decisionJoined } = Events;

export const handleDecisionJoined = inngest.createFunction(
  { id: 'handleDecisionJoined' },
  { event: decisionJoined.name },
  async ({ event, step }) => {
    const payload = decisionJoined.schema.parse(event.data);

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('decision/joined event has no id; skipping', {
        inviteId: payload.inviteId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: decisionJoinedVerb,
      payload,
      idempotencyKey,
    });

    return {
      message: `${result.notified ? result.inserted : 0} join notification(s) recorded`,
    };
  },
);
