import { db } from '@op/db/client';
import {
  type Activity,
  type Notification,
  activities,
  notifications,
  objectsInStorage,
  profiles,
} from '@op/db/schema';
import { and, desc, eq, isNull, ne } from 'drizzle-orm';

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
  filter?: NotificationListFilter;
}

export type NotificationListFilter = 'all' | 'unread';

export interface NotificationActor {
  id: string;
  name: string;
  avatarImage: { id: string; name: string } | null;
}

// The actor is read live, so a renamed actor or a new avatar shows on old rows.
export type NotificationListItem = Notification & {
  activity: Activity;
  actor: NotificationActor | null;
};

type NotificationCursor = { value: string; id: string };

export const listNotifications = async ({
  authUserId,
  limit = PAGE_LIMIT.md,
  cursor,
  filter = 'all',
}: ListNotificationsInput): Promise<{
  items: NotificationListItem[];
  next: string | null;
}> => {
  const decodedCursor = cursor
    ? decodeCursor<NotificationCursor>(cursor)
    : undefined;

  const rows = await db
    .select({
      notification: notifications,
      activity: activities,
      actorId: profiles.id,
      actorName: profiles.name,
      avatarId: objectsInStorage.id,
      avatarName: objectsInStorage.name,
    })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .leftJoin(profiles, eq(profiles.id, activities.actorId))
    .leftJoin(objectsInStorage, eq(objectsInStorage.id, profiles.avatarImageId))
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        hasVisibleSource(),
        // A seen-marker for a modal, with nothing for the feed to render.
        ne(activities.verb, PROCESS_ANNOUNCEMENT_VERB),
        filter === 'unread' ? isNull(notifications.readAt) : undefined,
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
    items: page.map(
      ({
        notification,
        activity,
        actorId,
        actorName,
        avatarId,
        avatarName,
      }) => ({
        ...notification,
        activity,
        actor:
          actorId && actorName
            ? {
                id: actorId,
                name: actorName,
                avatarImage:
                  avatarId && avatarName
                    ? { id: avatarId, name: avatarName }
                    : null,
              }
            : null,
      }),
    ),
    next,
  };
};
