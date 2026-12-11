import { proposalSubmittedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { proposalSubmitted } = Events;

export const handleProposalSubmitted = inngest.createFunction(
  { id: 'handleProposalSubmitted' },
  { event: proposalSubmitted.name },
  async ({ event, step }) => {
    const payload = proposalSubmitted.schema.parse(event.data);

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('proposal/submitted event has no id; skipping', {
        proposalId: payload.proposalId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: proposalSubmittedVerb,
      payload,
      idempotencyKey,
    });

    if (!result.notified) {
      return { message: result.message };
    }

    return {
      message: `${result.inserted} submission notification(s) recorded`,
    };
  },
);
