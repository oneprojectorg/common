import {
  filterByNotificationPreference,
  getProjectStewardAskedContext,
  listProjectStewardAskRecipients,
  listUndeliveredActivityNotifications,
  recordNotificationDeliveries,
} from '@op/common';
import { getProjectPath } from '@op/common/client';
import { OPURLConfig } from '@op/core';
import { OPBatchSend, ProjectStewardAskedEmail } from '@op/emails';
import { Events, inngest } from '@op/events';

import {
  groupNotificationsByRecipient,
  toDeliveryRecords,
} from './proposalCommentEmails';

const { projectStewardAskNotified } = Events;

/** Emails the Admins of an asked organization, in the category of the in-app notification. */
export const sendProjectStewardAskedEmails = inngest.createFunction(
  { id: 'sendProjectStewardAskedEmails' },
  { event: projectStewardAskNotified.name },
  async ({ event, step, runId }) => {
    const { projectProfileId, stewardProfileId, actorAuthUserId, askEventId } =
      projectStewardAskNotified.schema.parse(event.data);

    const context = await step.run('get-context', async () =>
      getProjectStewardAskedContext({
        projectProfileId,
        stewardProfileId,
        actorAuthUserId,
      }),
    );

    if (!context) {
      return { message: 'Steward ask is answered or gone; no email sent' };
    }

    const emailRecipients = await step.run('get-email-recipients', async () =>
      filterByNotificationPreference({
        recipients: await listProjectStewardAskRecipients({
          stewardProfileId,
          actorAuthUserId,
        }),
        category: 'relationshipRequests',
        channel: 'email',
      }),
    );

    const pending = await step.run('get-pending-emails', async () =>
      groupNotificationsByRecipient(
        await listUndeliveredActivityNotifications({
          channel: 'email',
          idempotencyKey: askEventId,
        }),
        emailRecipients,
      ),
    );

    if (pending.length === 0) {
      return { message: '0 steward ask email(s) sent' };
    }

    await step.run('send-emails', async () => {
      const projectUrl = `${OPURLConfig('APP').ENV_URL}${getProjectPath({ projectSlug: context.projectSlug })}`;
      const emailProps = {
        askerName: context.askerName,
        organizationName: context.organizationName,
        projectName: context.projectName,
      };

      const { data, errors } = await OPBatchSend(
        pending.map(({ email }) => ({
          to: email,
          subject: ProjectStewardAskedEmail.subject(emailProps),
          component: () =>
            ProjectStewardAskedEmail({ ...emailProps, projectUrl }),
        })),
        { idempotencyKeyPrefix: runId },
      );

      if (errors.length > 0) {
        throw new Error(`Email send failed: ${JSON.stringify(errors)}`);
      }

      await recordNotificationDeliveries(toDeliveryRecords(pending, data));
    });

    return { message: `${pending.length} steward ask email(s) sent` };
  },
);
