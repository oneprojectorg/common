import { db } from '@op/db/client';
import {
  type Activity,
  type Notification,
  activities,
  notifications,
} from '@op/db/schema';
import { and, desc, eq, ne } from 'drizzle-orm';

import {
  PAGE_LIMIT,
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../utils';
import { hasVisibleSource } from './notificationVisibility';
import { PROCESS_ANNOUNCEMENT_VERB } from './processAnnouncementSeen';

export interface ListNotificationsInput {
  authUserId: string;
  limit?: number;
  cursor?: string | null;
}

export type NotificationListItem = Notification & { activity: Activity };

type NotificationCursor = { value: string; id: string };

export const listNotifications = async ({
  authUserId,
  limit = PAGE_LIMIT.md,
  cursor,
}: ListNotificationsInput): Promise<{
  items: NotificationListItem[];
  next: string | null;
}> => {
  const decodedCursor = cursor
    ? decodeCursor<NotificationCursor>(cursor)
    : undefined;

  const rows = await db
    .select({ notification: notifications, activity: activities })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        hasVisibleSource(),
        // Its row only records that the account saw the announcement's modal;
        // the feed has nothing to render for it.
        ne(activities.verb, PROCESS_ANNOUNCEMENT_VERB),
        getCursorCondition({
          column: notifications.createdAt,
          tieBreakerColumn: notifications.id,
          cursor: decodedCursor,
          direction: 'desc',
        }),
      ),
    )
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const next =
    rows.length > limit && last && last.notification.createdAt != null
      ? encodeCursor<NotificationCursor>({
          value: last.notification.createdAt,
          id: last.notification.id,
        })
      : null;

  return {
    items: page.map(({ notification, activity }) => ({
      ...notification,
      activity,
    })),
    next,
  };
};
