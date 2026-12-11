import type { DbClient } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { and, eq, inArray, isNull, ne } from 'drizzle-orm';

export interface SupersedeNotificationsInput {
  db: DbClient;
  verb: string;
  objectType: string;
  objectIds: ReadonlyArray<string>;
  targetIds: ReadonlyArray<string>;
  exceptActivityId: string;
}

// A newer row replaces the open ones. Resolving them instead would show the
// recipient a confirmation for work they have not done.
export const supersedeNotifications = async ({
  db,
  verb,
  objectType,
  objectIds,
  targetIds,
  exceptActivityId,
}: SupersedeNotificationsInput): Promise<{ removed: number }> => {
  if (objectIds.length === 0 || targetIds.length === 0) {
    return { removed: 0 };
  }

  const rows = await db
    .delete(notifications)
    .where(
      and(
        eq(notifications.actionRequired, true),
        isNull(notifications.resolvedAt),
        inArray(
          notifications.activityId,
          db
            .select({ id: activities.id })
            .from(activities)
            .where(
              and(
                eq(activities.verb, verb),
                eq(activities.objectType, objectType),
                inArray(activities.objectId, [...objectIds]),
                inArray(activities.targetId, [...targetIds]),
                ne(activities.id, exceptActivityId),
              ),
            ),
        ),
      ),
    )
    .returning({ id: notifications.id });

  return { removed: rows.length };
};
