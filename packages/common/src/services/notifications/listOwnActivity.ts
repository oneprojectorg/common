import { db } from '@op/db/client';
import { activities, profiles } from '@op/db/schema';
import { logger } from '@op/logging';
import { and, desc, eq, inArray } from 'drizzle-orm';

import {
  PAGE_LIMIT,
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../utils';
import { hasVisibleSource } from './notificationVisibility';
import {
  OWN_ACTIVITY_VERBS,
  type OwnActivityRead,
  readOwnActivity,
} from './ownActivityViews';

export type OwnActivityItem = OwnActivityRead & {
  id: string;
  createdAt: string | null;
};

type OwnActivityCursor = { value: string; id: string };

// Reads activities_actor_id_created_at_id_idx. The target profile is read
// live, so a renamed profile shows its current name.
export const listOwnActivity = async ({
  profileId,
  limit = PAGE_LIMIT.sm,
  cursor,
}: {
  profileId: string;
  limit?: number;
  cursor?: string | null;
}): Promise<{ items: OwnActivityItem[]; next: string | null }> => {
  const decodedCursor = cursor
    ? decodeCursor<OwnActivityCursor>(cursor)
    : undefined;

  const rows = await db
    .select({
      activity: activities,
      targetName: profiles.name,
      targetSlug: profiles.slug,
      targetType: profiles.type,
    })
    .from(activities)
    .leftJoin(
      profiles,
      and(
        eq(activities.targetType, 'profile'),
        eq(profiles.id, activities.targetId),
      ),
    )
    .where(
      and(
        eq(activities.actorId, profileId),
        inArray(activities.verb, [...OWN_ACTIVITY_VERBS]),
        hasVisibleSource(),
        getCursorCondition({
          column: activities.createdAt,
          tieBreakerColumn: activities.id,
          cursor: decodedCursor,
          direction: 'desc',
        }),
      ),
    )
    .orderBy(desc(activities.createdAt), desc(activities.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const next =
    rows.length > limit && last && last.activity.createdAt != null
      ? encodeCursor<OwnActivityCursor>({
          value: last.activity.createdAt,
          id: last.activity.id,
        })
      : null;

  return {
    items: page.flatMap(({ activity, targetName, targetSlug, targetType }) => {
      const read = readOwnActivity({
        verb: activity.verb,
        snapshot: activity.snapshot,
        targetProfile:
          targetName && targetSlug && targetType
            ? { name: targetName, slug: targetSlug, type: targetType }
            : null,
      });
      if (!read) {
        logger.warn('Dropped an activity the home feed cannot render', {
          activityId: activity.id,
          verb: activity.verb,
        });
        return [];
      }
      return [{ ...read, id: activity.id, createdAt: activity.createdAt }];
    }),
    next,
  };
};
