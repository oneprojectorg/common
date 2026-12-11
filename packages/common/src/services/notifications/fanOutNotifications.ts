import { type DbClient, db as defaultDb } from '@op/db/client';
import { notifications } from '@op/db/schema';
import type { NotificationCategory } from '@op/db/schema';

// Postgres caps a statement at 65,535 bind parameters; four columns per row
// keeps a chunk far below it.
const INSERT_CHUNK_SIZE = 1000;

export interface FanOutNotificationsInput {
  activityId: string;
  authUserIds: string[];
  category: NotificationCategory;
  actionRequired?: boolean;
  chunkSize?: number;
  db?: DbClient;
}

export const fanOutNotifications = async ({
  activityId,
  authUserIds,
  category,
  actionRequired = false,
  chunkSize = INSERT_CHUNK_SIZE,
  db = defaultDb,
}: FanOutNotificationsInput): Promise<{ inserted: number }> => {
  const unique = [...new Set(authUserIds)];

  if (unique.length === 0) {
    return { inserted: 0 };
  }

  let inserted = 0;
  for (let start = 0; start < unique.length; start += chunkSize) {
    const rows = await db
      .insert(notifications)
      .values(
        unique.slice(start, start + chunkSize).map((authUserId) => ({
          activityId,
          authUserId,
          category,
          actionRequired,
        })),
      )
      .onConflictDoNothing({
        target: [notifications.activityId, notifications.authUserId],
      })
      .returning({ id: notifications.id });
    inserted += rows.length;
  }

  return { inserted };
};
