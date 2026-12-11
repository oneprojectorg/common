import type { DbClient } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { and, eq, exists, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

export interface SupersedeNotificationsInput {
  db: DbClient;
  verb: string;
  objectType: string;
  objectIds: ReadonlyArray<string>;
  targetIds: ReadonlyArray<string>;
}

const newerActivities = alias(activities, 'newer_activities');
const newerNotifications = alias(notifications, 'newer_notifications');

// A newer row replaces the open ones. Resolving them instead would show the
// recipient a confirmation for work they have not done. A row goes only when
// the same recipient has a newer open row, so runs that overlap keep the
// newest one.
export const supersedeNotifications = async ({
  db,
  verb,
  objectType,
  objectIds,
  targetIds,
}: SupersedeNotificationsInput): Promise<{
  removed: number;
  authUserIds: string[];
}> => {
  if (objectIds.length === 0 || targetIds.length === 0) {
    return { removed: 0, authUserIds: [] };
  }

  const rows = await db
    .delete(notifications)
    .where(
      and(
        eq(notifications.actionRequired, true),
        isNull(notifications.resolvedAt),
        exists(
          db
            .select({ id: activities.id })
            .from(activities)
            .innerJoin(
              newerActivities,
              and(
                eq(newerActivities.verb, activities.verb),
                eq(newerActivities.objectType, activities.objectType),
                eq(newerActivities.objectId, activities.objectId),
                eq(newerActivities.targetId, activities.targetId),
                sql`(${newerActivities.createdAt}, ${newerActivities.id}) > (${activities.createdAt}, ${activities.id})`,
              ),
            )
            .innerJoin(
              newerNotifications,
              and(
                eq(newerNotifications.activityId, newerActivities.id),
                eq(newerNotifications.authUserId, notifications.authUserId),
                eq(newerNotifications.actionRequired, true),
                isNull(newerNotifications.resolvedAt),
              ),
            )
            .where(
              and(
                eq(activities.id, notifications.activityId),
                eq(activities.verb, verb),
                eq(activities.objectType, objectType),
                inArray(activities.objectId, [...objectIds]),
                inArray(activities.targetId, [...targetIds]),
              ),
            ),
        ),
      ),
    )
    .returning({ authUserId: notifications.authUserId });

  return {
    removed: rows.length,
    authUserIds: [...new Set(rows.map(({ authUserId }) => authUserId))],
  };
};
