import { getStoredTraceCarrier, proposalCommentPostedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { proposalCommentPosted, proposalCommentNotified } = Events;

export const handleProposalCommentPosted = inngest.createFunction(
  { id: 'handleProposalCommentPosted' },
  { event: proposalCommentPosted.name },
  async ({ event, step }) => {
    const payload = proposalCommentPosted.schema.parse(event.data);
    const { postId, proposalId, authorProfileId } = payload;

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('proposalComment/posted event has no id; skipping', {
        postId,
        proposalId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const result = await runVerbPipeline({
      step,
      definition: proposalCommentPostedVerb,
      payload: { postId, proposalId, authorProfileId },
      idempotencyKey,
    });

    if (!result.notified) {
      return { message: result.message };
    }

    const traceCarrier = getStoredTraceCarrier(event.data);
    await step.sendEvent('request-email', {
      name: proposalCommentNotified.name,
      data: {
        postId,
        proposalId,
        authorProfileId,
        ...(traceCarrier ? { _trace: traceCarrier } : {}),
      },
    });

    return {
      message: `${result.inserted} proposal comment notification(s) recorded; email requested`,
    };
  },
);
