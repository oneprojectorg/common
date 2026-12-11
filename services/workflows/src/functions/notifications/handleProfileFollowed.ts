import { profileFollowedVerb } from '@op/common';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { runVerbPipeline } from './runVerbPipeline';

const { profileFollowed } = Events;

export const handleProfileFollowed = inngest.createFunction(
  { id: 'handleProfileFollowed' },
  { event: profileFollowed.name },
  async ({ event, step }) => {
    const payload = profileFollowed.schema.parse(event.data);

    const idempotencyKey = event.id;
    if (!idempotencyKey) {
      logger.error('profile/followed event has no id; skipping', {
        followedProfileId: payload.followedProfileId,
      });
      return { message: 'Event has no id; skipped' };
    }

    // A follow, unfollow and follow again writes a second event and row.
    const result = await runVerbPipeline({
      step,
      definition: profileFollowedVerb,
      payload,
      idempotencyKey,
    });

    return {
      message: `${result.notified ? result.inserted : 0} follow notification(s) recorded`,
    };
  },
);
