import { profileInvitedVerb, recordVerbActivity } from '@op/common';
import { Events, inngest } from '@op/events';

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
    const inserted = await step.run('record-invites', async () => {
      let total = 0;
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
      }
      return total;
    });

    return { message: `${inserted} invite notification(s) recorded` };
  },
);
