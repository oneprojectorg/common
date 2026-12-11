import {
  getNotificationChannels,
  profileInvitedVerb,
  recordVerbActivity,
} from '@op/common';
import { Events, inngest } from '@op/events';
import { realtime } from '@op/realtime/server';

import { deriveIdempotencyKey } from './deriveIdempotencyKey';
import { fanOutUnlessClosed } from './runVerbPipeline';

const { profileInviteSent } = Events;

// Only the ids: the email function owns the rest of the payload.
const invitesSentIdsSchema = profileInviteSent.schema.pick({ inviteIds: true });

// Keyed on the invite, so a resend of the same invite adds no second row.
export const handleProfileInvitesSent = inngest.createFunction(
  { id: 'handleProfileInvitesSent' },
  { event: profileInviteSent.name },
  async ({ event, step }) => {
    const { inviteIds } = invitesSentIdsSchema.parse(event.data);

    // One step for every invite, so a large batch stays under the step limit.
    const written = await step.run('record-invites', async () => {
      let total = 0;
      const notifiedAuthUserIds: Array<string> = [];
      for (const inviteId of inviteIds) {
        const payload = { inviteId };
        const recorded = await recordVerbActivity({
          definition: profileInvitedVerb,
          payload,
          idempotencyKey: deriveIdempotencyKey(inviteId, 'invite'),
        });
        if (!recorded) {
          continue;
        }
        const recipients = await profileInvitedVerb.resolveRecipients(
          recorded.context,
          payload,
        );
        const result = await fanOutUnlessClosed({
          definition: profileInvitedVerb,
          payload,
          activityId: recorded.activity.id,
          recipients,
        });
        total += result.inserted;
        if (result.inserted > 0) {
          notifiedAuthUserIds.push(
            ...recipients.map(({ authUserId }) => authUserId),
          );
        }
      }
      return { inserted: total, notifiedAuthUserIds };
    });

    if (written.notifiedAuthUserIds.length > 0) {
      await step.run('publish-invites', () =>
        realtime.publishMany(
          getNotificationChannels({
            authUserIds: written.notifiedAuthUserIds,
          }),
          { mutationId: crypto.randomUUID() },
        ),
      );
    }

    return {
      message: `${written.inserted} invite notification(s) recorded`,
    };
  },
);
