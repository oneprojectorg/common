import type { DbClient } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';

export interface ResolveNotificationsInput {
  db: DbClient;
  verb: string;
  objectType: string;
  objectIds: ReadonlyArray<string>;
  targetIds?: ReadonlyArray<string>;
}

export const resolveNotifications = async ({
  db,
  verb,
  objectType,
  objectIds,
  targetIds,
}: ResolveNotificationsInput): Promise<{
  resolved: number;
  authUserIds: string[];
}> => {
  if (objectIds.length === 0 || targetIds?.length === 0) {
    return { resolved: 0, authUserIds: [] };
  }

  const rows = await db
    .update(notifications)
    .set({
      resolvedAt: sql`now()`,
      readAt: sql`coalesce(${notifications.readAt}, now())`,
    })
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
                targetIds
                  ? inArray(activities.targetId, [...targetIds])
                  : undefined,
              ),
            ),
        ),
      ),
    )
    .returning({ authUserId: notifications.authUserId });

  return {
    resolved: rows.length,
    authUserIds: [...new Set(rows.map(({ authUserId }) => authUserId))],
  };
};
