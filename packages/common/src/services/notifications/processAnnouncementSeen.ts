import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { sql } from 'drizzle-orm';

import { CommonError } from '../../utils/error';

/**
 * The announcement that members can set up their own process, as one activity
 * that every account shares. It has no domain write behind it, so it skips the
 * outbox: the first account to see it creates the row, under a fixed key.
 *
 * Purpose-built for that one announcement. A second one is the time to make
 * it a verb definition with its own fan-out.
 */
export const PROCESS_ANNOUNCEMENT_VERB = 'processCreation/announced';

const PROCESS_ANNOUNCEMENT_IDEMPOTENCY_KEY =
  '5c0f6a0e-8f0b-4a53-9d2e-2b7f7c1c6a41';

const NOW = sql`(now() AT TIME ZONE 'utc'::text)`;

/** Whether the account has met the announcement, on any device. */
export const getProcessAnnouncementSeen = async ({
  authUserId,
}: {
  authUserId: string;
}): Promise<boolean> => {
  const seen = await db.query.notifications.findFirst({
    where: {
      authUserId,
      activity: { idempotencyKey: PROCESS_ANNOUNCEMENT_IDEMPOTENCY_KEY },
    },
    columns: { id: true },
  });

  return seen !== undefined;
};

/**
 * Records that the account has met the announcement: its notification row
 * exists. Written already read, so it never counts toward the unread badge.
 * Safe to repeat.
 */
export const markProcessAnnouncementSeen = async ({
  authUserId,
}: {
  authUserId: string;
}): Promise<void> => {
  await db
    .insert(activities)
    .values({
      idempotencyKey: PROCESS_ANNOUNCEMENT_IDEMPOTENCY_KEY,
      verb: PROCESS_ANNOUNCEMENT_VERB,
      objectType: 'announcement',
      snapshot: { announcement: 'processCreation' },
    })
    .onConflictDoNothing({ target: activities.idempotencyKey });

  const activity = await db.query.activities.findFirst({
    where: { idempotencyKey: PROCESS_ANNOUNCEMENT_IDEMPOTENCY_KEY },
    columns: { id: true },
  });

  if (!activity) {
    throw new CommonError('Process announcement activity not found');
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
