import { logger } from '@op/logging';
import { createHmac } from 'node:crypto';

import { Channels, type NotificationsChannel } from '../../realtime';

let hasWarnedMissingKey = false;

// Channel names are public, so a user's bell channel is an HMAC of the user:
// a plain id would show anyone when that person gets a notification.
export const getNotificationChannels = ({
  authUserIds,
}: {
  authUserIds: ReadonlyArray<string>;
}): NotificationsChannel[] => {
  const key = process.env.REALTIME_CHANNEL_SECRET;
  if (!key) {
    if (!hasWarnedMissingKey) {
      hasWarnedMissingKey = true;
      logger.warn(
        'REALTIME_CHANNEL_SECRET is unset; the notification bell will not refresh live',
      );
    }
    return [];
  }

  return Array.from(new Set(authUserIds), (authUserId) =>
    Channels.notifications(
      createHmac('sha256', key)
        .update(`notifications:${authUserId}`)
        .digest('hex')
        .slice(0, 32),
    ),
  );
};
