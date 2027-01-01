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
import { getPostAuthorPseudonyms } from '../posts/postPseudonyms';
import { hasVisibleSource } from './notificationVisibility';
import { PROCESS_ANNOUNCEMENT_VERB } from './processAnnouncementSeen';
import { COMMENT_POSTED, PROPOSAL_COMMENT_POSTED } from './views';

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
        // A seen-marker for a modal, with nothing for the feed to render.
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

  const items = page.map(({ notification, activity }) => ({
    ...notification,
    activity,
  }));

  return { items: await redactAnonymousCommenters(items), next };
};

const COMMENT_VERBS = new Set([PROPOSAL_COMMENT_POSTED, COMMENT_POSTED]);

const commentPostId = (item: NotificationListItem) =>
  COMMENT_VERBS.has(item.activity.verb) &&
  item.activity.objectType === 'post' &&
  item.activity.objectId
    ? item.activity.objectId
    : null;

const redactAnonymousCommenters = async (
  items: NotificationListItem[],
): Promise<NotificationListItem[]> => {
  const postIds = items.map(commentPostId);
  const pseudonyms = await getPostAuthorPseudonyms(
    postIds.flatMap((postId) => (postId ? [postId] : [])),
  );
  if (pseudonyms.size === 0) {
    return items;
  }

  return items.map((item, index) => {
    const postId = postIds[index];
    const participantNumber = postId ? pseudonyms.get(postId) : undefined;
    if (participantNumber === undefined || !isRecord(item.activity.snapshot)) {
      return item;
    }
    return {
      ...item,
      activity: {
        ...item.activity,
        actorId: null,
        snapshot: {
          ...item.activity.snapshot,
          commenterName: '',
          participantNumber,
        },
      },
    };
  });
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
