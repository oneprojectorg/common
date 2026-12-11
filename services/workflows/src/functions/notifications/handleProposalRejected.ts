import { proposalRejectedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { proposalRejected } = Events;

export const handleProposalRejected = inngest.createFunction(
  { id: 'handleProposalRejected' },
  { event: proposalRejected.name },
  async ({ event, step }) => {
    const payload = proposalRejected.schema.parse(event.data);

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('proposal/rejected event has no id; skipping', {
        proposalId: payload.proposalId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: proposalRejectedVerb,
      payload,
      idempotencyKey,
    });

    if (!result.notified) {
      return { message: result.message };
    }

    return {
      message: `${result.inserted} rejection notification(s) recorded`,
    };
  },
);
