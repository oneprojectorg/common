import { db } from '@op/db/client';
import {
  type Notification,
  activities,
  notificationDeliveries,
  notifications,
} from '@op/db/schema';
import { and, asc, eq, isNull } from 'drizzle-orm';

export interface ListUndeliveredNotificationsInput {
  channel: string;
  verb: string;
  actorId: string;
  targetId: string;
}

export const listUndeliveredNotifications = async ({
  channel,
  verb,
  actorId,
  targetId,
}: ListUndeliveredNotificationsInput): Promise<Notification[]> => {
  const rows = await db
    .select({ notification: notifications })
    .from(notifications)
    .innerJoin(activities, eq(activities.id, notifications.activityId))
    .leftJoin(
      notificationDeliveries,
      and(
        eq(notificationDeliveries.notificationId, notifications.id),
        eq(notificationDeliveries.channel, channel),
      ),
    )
    .where(
      and(
        eq(activities.targetId, targetId),
        eq(activities.actorId, actorId),
        eq(activities.verb, verb),
        isNull(notificationDeliveries.id),
      ),
    )
    .orderBy(asc(notifications.id));

  return rows.map((row) => row.notification);
};

/** The notifications of one activity, by its idempotency key, with no delivery on the channel yet. */
export const listUndeliveredActivityNotifications = async ({
  channel,
  idempotencyKey,
}: {
  channel: string;
  idempotencyKey: string;
}): Promise<Notification[]> => {
  const rows = await db
    .select({ notification: notifications })
    .from(notifications)
    .innerJoin(activities, eq(activities.id, notifications.activityId))
    .leftJoin(
      notificationDeliveries,
      and(
        eq(notificationDeliveries.notificationId, notifications.id),
        eq(notificationDeliveries.channel, channel),
      ),
    )
    .where(
      and(
        eq(activities.idempotencyKey, idempotencyKey),
        isNull(notificationDeliveries.id),
      ),
    )
    .orderBy(asc(notifications.id));

  return rows.map((row) => row.notification);
};

export interface NotificationDeliveryRecord {
  notificationId: string;
  channel: string;
  providerMessageId?: string | null;
  status: string;
}

export const recordNotificationDeliveries = async (
  rows: NotificationDeliveryRecord[],
): Promise<void> => {
  if (rows.length === 0) {
    return;
  }

  await db.insert(notificationDeliveries).values(rows);
};
