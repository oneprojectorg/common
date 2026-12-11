import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { and, eq, inArray, or } from 'drizzle-orm';

import type { NotificationsChannel } from '../../realtime';
import { getNotificationChannels } from './getNotificationChannels';

// The bells that a change to this source hides or shows rows in, for a
// request whose write flips a visibility rule without touching notifications.
export const getNotificationChannelsForSource = async ({
  type,
  ids,
}: {
  type: string;
  ids: ReadonlyArray<string>;
}): Promise<NotificationsChannel[]> => {
  if (ids.length === 0) {
    return [];
  }

  const rows = await db
    .selectDistinct({ authUserId: notifications.authUserId })
    .from(notifications)
    .innerJoin(activities, eq(activities.id, notifications.activityId))
    .where(
      or(
        and(
          eq(activities.objectType, type),
          inArray(activities.objectId, [...ids]),
        ),
        and(
          eq(activities.targetType, type),
          inArray(activities.targetId, [...ids]),
        ),
      ),
    );

  return getNotificationChannels({
    authUserIds: rows.map(({ authUserId }) => authUserId),
  });
};
