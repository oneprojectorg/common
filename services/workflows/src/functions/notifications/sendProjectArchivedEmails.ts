import {
  filterByNotificationPreference,
  getProjectArchivedContext,
  listProjectFollowerRecipients,
  listUndeliveredActivityNotifications,
  recordNotificationDeliveries,
} from '@op/common';
import { getProjectPath } from '@op/common/client';
import { OPURLConfig } from '@op/core';
import { OPBatchSend, ProjectArchivedEmail } from '@op/emails';
import { Events, inngest } from '@op/events';

import {
  groupNotificationsByRecipient,
  toDeliveryRecords,
} from './proposalCommentEmails';

const { projectArchiveNotified } = Events;

/** Emails the followers of an archived project, in the category of the in-app notification. */
export const sendProjectArchivedEmails = inngest.createFunction(
  { id: 'sendProjectArchivedEmails' },
  { event: projectArchiveNotified.name },
  async ({ event, step, runId }) => {
    const {
      statusUpdateId,
      projectProfileId,
      actorAuthUserId,
      archiveEventId,
    } = projectArchiveNotified.schema.parse(event.data);

    const context = await step.run('get-context', async () =>
      getProjectArchivedContext({
        statusUpdateId,
        projectProfileId,
        actorAuthUserId,
      }),
    );

    if (!context) {
      return { message: 'Project is no longer archived; no email sent' };
    }

    const emailRecipients = await step.run('get-email-recipients', async () =>
      filterByNotificationPreference({
        recipients: await listProjectFollowerRecipients({
          projectProfileId,
          author: context.actor,
          posterAuthUserId: actorAuthUserId,
        }),
        category: 'thingsYouFollow',
        channel: 'email',
      }),
    );

    const pending = await step.run('get-pending-emails', async () =>
      groupNotificationsByRecipient(
        await listUndeliveredActivityNotifications({
          channel: 'email',
          idempotencyKey: archiveEventId,
        }),
        emailRecipients,
      ),
    );

    if (pending.length === 0) {
      return { message: '0 project archive email(s) sent' };
    }

    await step.run('send-emails', async () => {
      const projectUrl = `${OPURLConfig('APP').ENV_URL}${getProjectPath({ projectSlug: context.projectSlug })}`;
      const emailProps = {
        stewardName: context.actor.name,
        projectName: context.projectName,
      };

      const { data, errors } = await OPBatchSend(
        pending.map(({ email }) => ({
          to: email,
          subject: ProjectArchivedEmail.subject(emailProps),
          component: () =>
            ProjectArchivedEmail({
              ...emailProps,
              reason: context.note,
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

    return { message: `${pending.length} project archive email(s) sent` };
  },
);
