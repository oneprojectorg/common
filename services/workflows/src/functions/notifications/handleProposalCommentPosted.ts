import {
  fanOutNotifications,
  getStoredTraceCarrier,
  hasActiveModerationFlag,
  listProfileRecipients,
  recordProposalCommentActivity,
} from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

const { proposalCommentPosted, proposalCommentNotified } = Events;

export const handleProposalCommentPosted = inngest.createFunction(
  { id: 'handleProposalCommentPosted' },
  { event: proposalCommentPosted.name },
  async ({ event, step }) => {
    const { postId, proposalId, authorProfileId } =
      proposalCommentPosted.schema.parse(event.data);

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('proposalComment/posted event has no id; skipping', {
        postId,
        proposalId,
      });
      return { message: 'Event has no id; skipped' };
    }

    const recorded = await step.run('record-activity', async () =>
      recordProposalCommentActivity({
        idempotencyKey,
        postId,
        proposalId,
        authorProfileId,
      }),
    );

    if (!recorded) {
      return { message: 'Comment context is gone; nothing recorded' };
    }

    const { activity, context } = recorded;

    if (
      !context.submittedBy ||
      context.submittedByProfileId === authorProfileId
    ) {
      return { message: 'Commenter is the proposal author; no notification' };
    }

    const isHidden = await step.run('check-moderation', async () =>
      hasActiveModerationFlag('post', postId),
    );

    if (isHidden) {
      return { message: 'Moderation hides the comment; no notification' };
    }

    const submittedBy = context.submittedBy;
    const recipients = await step.run('get-recipients', async () =>
      listProfileRecipients(submittedBy),
    );

    if (recipients.length === 0) {
      return { message: 'No recipients' };
    }

    const { inserted } = await step.run('fan-out', async () =>
      fanOutNotifications({
        activityId: activity.id,
        authUserIds: recipients.map(({ authUserId }) => authUserId),
        category: 'proposalsAndComments',
      }),
    );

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
      message: `${inserted} proposal comment notification(s) recorded; email requested`,
    };
  },
);
