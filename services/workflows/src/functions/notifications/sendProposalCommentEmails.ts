import {
  filterByNotificationPreference,
  getProposalCommentContext,
  listProfileRecipients,
  listUndeliveredNotifications,
  recordNotificationDeliveries,
} from '@op/common';
import { getProposalPath } from '@op/common/client';
import { OPURLConfig } from '@op/core';
import { CommentNotificationEmail, OPBatchSend } from '@op/emails';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { clipCommentContext } from './commentContext';
import {
  groupNotificationsByRecipient,
  toDeliveryRecords,
} from './proposalCommentEmails';

const { proposalCommentPosted, proposalCommentNotified } = Events;

export const sendProposalCommentEmails = inngest.createFunction(
  {
    id: 'sendProposalCommentEmails',
    // Runs once a commenter has been quiet on a proposal for a minute, with
    // the burst's last event. Every notification still undelivered by email
    // for that commenter and proposal goes into the one email.
    debounce: {
      key: 'event.data.authorProfileId + "-" + event.data.proposalId',
      period: '1m',
      timeout: '5m',
    },
  },
  { event: proposalCommentNotified.name },
  async ({ event, step, runId }) => {
    const { postId, proposalId, authorProfileId } =
      proposalCommentNotified.schema.parse(event.data);

    const context = await step.run('get-context', async () =>
      getProposalCommentContext({ postId, proposalId, authorProfileId }),
    );

    if (!context?.submittedBy) {
      return { message: 'Comment context is gone; no email sent' };
    }

    const { submittedBy, decisionSlug } = context;
    if (!decisionSlug) {
      logger.error(
        'Cannot build proposal comment URL: proposal has no decision profile',
        { proposalId },
      );
      return { message: 'Proposal has no decision profile; no email sent' };
    }

    const emailRecipients = await step.run('get-email-recipients', async () =>
      filterByNotificationPreference({
        recipients: await listProfileRecipients(submittedBy),
        category: 'proposalsAndComments',
        channel: 'email',
      }),
    );

    const pending = await step.run('get-pending-emails', async () =>
      groupNotificationsByRecipient(
        await listUndeliveredNotifications({
          channel: 'email',
          verb: proposalCommentPosted.name,
          actorId: authorProfileId,
          targetId: proposalId,
        }),
        emailRecipients,
      ),
    );

    if (pending.length === 0) {
      return { message: '0 proposal comment email(s) sent' };
    }

    await step.run('send-emails', async () => {
      const baseUrl = OPURLConfig('APP').ENV_URL;
      const contentUrl = `${baseUrl}${getProposalPath({ decisionSlug, proposalProfileId: context.proposalProfileId })}`;
      const contextName = clipCommentContext(context.proposalTitle);

      const commenterLabel = CommentNotificationEmail.commenterLabel({
        name: context.commenterName,
        participantNumber: context.participantNumber,
      });

      const { data, errors } = await OPBatchSend(
        pending.map(({ email }) => ({
          to: email,
          from: `${commenterLabel} via Common`,
          subject: CommentNotificationEmail.subject(commenterLabel, 'proposal'),
          component: () =>
            CommentNotificationEmail({
              commenterName: commenterLabel,
              postContent: context.proposalTitle,
              commentContent: context.commentContent,
              postUrl: contentUrl,
              recipientName: submittedBy.name ?? '',
              contentType: 'proposal',
              contextName,
              postedIn: context.processName,
            }),
        })),
        { idempotencyKeyPrefix: runId },
      );

      if (errors.length > 0) {
        throw new Error(`Email send failed: ${JSON.stringify(errors)}`);
      }

      await recordNotificationDeliveries(toDeliveryRecords(pending, data));
    });

    return { message: `${pending.length} proposal comment email(s) sent` };
  },
);
