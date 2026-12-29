import {
  filterByNotificationPreference,
  getProjectUpdateContext,
  listProjectFollowerRecipients,
  listUndeliveredNotifications,
  recordNotificationDeliveries,
} from '@op/common';
import { getProjectPath } from '@op/common/client';
import { OPURLConfig } from '@op/core';
import { OPBatchSend, ProjectUpdateNotificationEmail } from '@op/emails';
import { Events, inngest } from '@op/events';

import {
  groupNotificationsByRecipient,
  toDeliveryRecords,
} from './proposalCommentEmails';

const { projectUpdatePosted, projectUpdateNotified } = Events;

export const sendProjectUpdateEmails = inngest.createFunction(
  {
    id: 'sendProjectUpdateEmails',
    // Runs once an author has been quiet on a project for a minute, with the
    // burst's last event. Every notification still undelivered by email for
    // that author and project goes into the one email.
    debounce: {
      key: 'event.data.authorProfileId + "-" + event.data.projectProfileId',
      period: '1m',
      timeout: '5m',
    },
  },
  { event: projectUpdateNotified.name },
  async ({ event, step, runId }) => {
    const payload = projectUpdateNotified.schema.parse(event.data);
    const { projectProfileId, authorProfileId, posterAuthUserId } = payload;

    const context = await step.run('get-context', async () =>
      getProjectUpdateContext(payload),
    );

    if (!context) {
      return { message: 'Project update is gone; no email sent' };
    }

    const emailRecipients = await step.run('get-email-recipients', async () =>
      filterByNotificationPreference({
        recipients: await listProjectFollowerRecipients({
          projectProfileId,
          author: context.author,
          posterAuthUserId,
        }),
        category: 'thingsYouFollow',
        channel: 'email',
      }),
    );

    const pending = await step.run('get-pending-emails', async () =>
      groupNotificationsByRecipient(
        await listUndeliveredNotifications({
          channel: 'email',
          verb: projectUpdatePosted.name,
          actorId: authorProfileId,
          targetId: projectProfileId,
        }),
        emailRecipients,
      ),
    );

    if (pending.length === 0) {
      return { message: '0 project update email(s) sent' };
    }

    await step.run('send-emails', async () => {
      const projectUrl = `${OPURLConfig('APP').ENV_URL}${getProjectPath({ projectSlug: context.projectSlug })}`;

      const { data, errors } = await OPBatchSend(
        pending.map(({ email }) => ({
          to: email,
          subject: ProjectUpdateNotificationEmail.subject(
            context.author.name,
            context.projectName,
          ),
          component: () =>
            ProjectUpdateNotificationEmail({
              authorName: context.author.name,
              projectName: context.projectName,
              updateContent: context.updateContent,
              projectUrl,
            }),
        })),
        { idempotencyKeyPrefix: runId },
      );

      if (errors.length > 0) {
        throw new Error(`Email send failed: ${JSON.stringify(errors)}`);
      }

      await recordNotificationDeliveries(toDeliveryRecords(pending, data));
    });

    return { message: `${pending.length} project update email(s) sent` };
  },
);
