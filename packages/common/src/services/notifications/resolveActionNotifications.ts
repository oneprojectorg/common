import { type DbClient, and, eq, inArray, isNull, sql } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';

/**
 * Stamps `resolved_at` on the action-required notifications of activities
 * with this verb, target and one of these objects, for every recipient
 * (ADR 0023). Call it in the transaction that completes the action.
 */
export const resolveActionNotifications = async ({
  db,
  verb,
  targetId,
  objectIds,
}: {
  db: DbClient;
  verb: string;
  targetId: string;
  objectIds: string[];
}): Promise<{ resolved: number }> => {
  if (objectIds.length === 0) {
    return { resolved: 0 };
  }

  const resolvedActivityIds = db
    .select({ id: activities.id })
    .from(activities)
    .where(
      and(
        eq(activities.verb, verb),
        eq(activities.targetId, targetId),
        inArray(activities.objectId, objectIds),
      ),
    );

  const rows = await db
    .update(notifications)
    .set({ resolvedAt: sql`(now() AT TIME ZONE 'utc'::text)` })
    .where(
      and(
        inArray(notifications.activityId, resolvedActivityIds),
        eq(notifications.actionRequired, true),
        isNull(notifications.resolvedAt),
      ),
    )
    .returning({ id: notifications.id });

  return { resolved: rows.length };
};
