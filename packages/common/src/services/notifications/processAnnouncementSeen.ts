import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { and, eq, sql } from 'drizzle-orm';

import { NotFoundError } from '../../utils/error';

/**
 * Throwaway reader and writer: only the rows are meant to last.
 *
 * One activity shared by every account. No domain write sits behind it, so it
 * skips the outbox: the first account to dismiss it creates the row.
 */
export const PROCESS_ANNOUNCEMENT_VERB = 'processCreation/announced';

const PROCESS_ANNOUNCEMENT_IDEMPOTENCY_KEY =
  '5c0f6a0e-8f0b-4a53-9d2e-2b7f7c1c6a41';

const NOW = sql`(now() AT TIME ZONE 'utc'::text)`;

export const hasSeenProcessAnnouncement = async ({
  authUserId,
}: {
  authUserId: string;
}): Promise<boolean> => {
  // A join from the one activity, so both lookups hit unique indexes.
  const [seen] = await db
    .select({ id: notifications.id })
    .from(activities)
    .innerJoin(notifications, eq(notifications.activityId, activities.id))
    .where(
      and(
        eq(activities.idempotencyKey, PROCESS_ANNOUNCEMENT_IDEMPOTENCY_KEY),
        eq(notifications.authUserId, authUserId),
      ),
    )
    .limit(1);

  return seen !== undefined;
};

/** Idempotent. Written as read, so it never counts as unread. */
export const markProcessAnnouncementSeen = async ({
  authUserId,
}: {
  authUserId: string;
}): Promise<void> => {
  const [inserted] = await db
    .insert(activities)
    .values({
      idempotencyKey: PROCESS_ANNOUNCEMENT_IDEMPOTENCY_KEY,
      verb: PROCESS_ANNOUNCEMENT_VERB,
      objectType: 'announcement',
      snapshot: { announcement: 'processCreation' },
    })
    .onConflictDoNothing({ target: activities.idempotencyKey })
    .returning({ id: activities.id });

  const activity =
    inserted ??
    (await db.query.activities.findFirst({
      where: { idempotencyKey: PROCESS_ANNOUNCEMENT_IDEMPOTENCY_KEY },
      columns: { id: true },
    }));

  if (!activity) {
    throw new NotFoundError('Process announcement activity');
  }

  await db
    .insert(notifications)
    .values({
      activityId: activity.id,
      authUserId,
      category: 'processUpdates',
      seenAt: NOW,
      readAt: NOW,
    })
    .onConflictDoNothing({
      target: [notifications.activityId, notifications.authUserId],
    });
};
