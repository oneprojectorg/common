import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';

import { hasVisibleSource } from './notificationVisibility';

const READ_NOW = {
  readAt: sql`(now() AT TIME ZONE 'utc'::text)`,
  seenAt: sql`coalesce(${notifications.seenAt}, (now() AT TIME ZONE 'utc'::text))`,
};

const countVisibleNotifications = async ({
  authUserId,
  state,
}: {
  authUserId: string;
  state: typeof notifications.readAt | typeof notifications.seenAt;
}): Promise<number> => {
  const [row] = await db
    .select({ count: count() })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        isNull(state),
        hasVisibleSource(),
      ),
    );

  return row?.count ?? 0;
};

export const getUnreadNotificationCount = ({
  authUserId,
}: {
  authUserId: string;
}): Promise<number> =>
  countVisibleNotifications({ authUserId, state: notifications.readAt });

export const getUnseenNotificationCount = ({
  authUserId,
}: {
  authUserId: string;
}): Promise<number> =>
  countVisibleNotifications({ authUserId, state: notifications.seenAt });

export const markAllNotificationsSeen = async ({
  authUserId,
}: {
  authUserId: string;
}): Promise<{ updated: number }> => {
  const rows = await db
    .update(notifications)
    .set({ seenAt: sql`(now() AT TIME ZONE 'utc'::text)` })
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        isNull(notifications.seenAt),
      ),
    )
    .returning({ id: notifications.id });

  return { updated: rows.length };
};

export const markNotificationsRead = async ({
  authUserId,
  notificationIds,
}: {
  authUserId: string;
  notificationIds: string[];
}): Promise<{ updated: number }> => {
  if (notificationIds.length === 0) {
    return { updated: 0 };
  }

  const rows = await db
    .update(notifications)
    .set(READ_NOW)
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        inArray(notifications.id, notificationIds),
        isNull(notifications.readAt),
      ),
    )
    .returning({ id: notifications.id });

  return { updated: rows.length };
};

export const markAllNotificationsRead = async ({
  authUserId,
}: {
  authUserId: string;
}): Promise<{ updated: number }> => {
  const rows = await db
    .update(notifications)
    .set(READ_NOW)
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        isNull(notifications.readAt),
      ),
    )
    .returning({ id: notifications.id });

  return { updated: rows.length };
};
