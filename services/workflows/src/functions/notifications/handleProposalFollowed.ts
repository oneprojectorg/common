import { proposalFollowedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { proposalFollowed } = Events;

export const handleProposalFollowed = inngest.createFunction(
  { id: 'handleProposalFollowed' },
  { event: proposalFollowed.name },
  async ({ event, step }) => {
    const payload = proposalFollowed.schema.parse(event.data);

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('proposal/followed event has no id; skipping', {
        proposalId: payload.proposalId,
      });
      return { message: 'Event has no id; skipped' };
    }

    // A follow, unfollow and follow again writes a second event and row.
    const result = await runVerbPipeline({
      step,
      definition: proposalFollowedVerb,
      payload,
      idempotencyKey,
    });

    return {
      message: `${result.notified ? result.inserted : 0} follow notification(s) recorded`,
    };
  },
);
