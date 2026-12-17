import { db } from '@op/db/client';
import {
  type Activity,
  type Notification,
  activities,
  notifications,
} from '@op/db/schema';
import { and, desc, eq, ne } from 'drizzle-orm';
import type { z } from 'zod';

import {
  PAGE_LIMIT,
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../utils';
import {
  getProposalPseudonyms,
  proposalPseudonymKey,
} from '../decision/getProcessPseudonymIndex';
import { hasVisibleSource } from './notificationVisibility';
import { PROCESS_ANNOUNCEMENT_VERB } from './processAnnouncementSeen';
import {
  COMMENT_POSTED,
  PROPOSAL_COMMENT_POSTED,
  postCommentSnapshotSchema,
  proposalCommentSnapshotSchema,
} from './views';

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

const commentSnapshotSchemas: Record<string, z.ZodType<CommenterSnapshot>> = {
  [PROPOSAL_COMMENT_POSTED]: proposalCommentSnapshotSchema,
  [COMMENT_POSTED]: postCommentSnapshotSchema,
};

type CommenterSnapshot = { proposalProfileId?: string | null };

const commenterPair = (item: NotificationListItem) => {
  const schema = commentSnapshotSchemas[item.activity.verb];
  const parsed = schema?.safeParse(item.activity.snapshot);
  const proposalProfileId = parsed?.success
    ? parsed.data.proposalProfileId
    : null;
  return proposalProfileId && item.activity.actorId
    ? { proposalProfileId, profileId: item.activity.actorId }
    : null;
};

const redactAnonymousCommenters = async (
  items: NotificationListItem[],
): Promise<NotificationListItem[]> => {
  const pairs = items.flatMap((item) => {
    const pair = commenterPair(item);
    return pair ? [pair] : [];
  });
  const pseudonyms = await getProposalPseudonyms({ pairs });
  if (pseudonyms.size === 0) {
    return items;
  }

  return items.map((item) => {
    const pair = commenterPair(item);
    const participantNumber = pair
      ? pseudonyms.get(
          proposalPseudonymKey(pair.proposalProfileId, pair.profileId),
        )
      : undefined;
    if (participantNumber === undefined || !isRecord(item.activity.snapshot)) {
      return item;
    }
    return {
      ...item,
      activity: {
        ...item.activity,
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
