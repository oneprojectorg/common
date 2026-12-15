import { db } from '@op/db/client';
import {
  type Activity,
  type Notification,
  activities,
  notifications,
  objectsInStorage,
  processInstances,
  profiles,
  proposals,
} from '@op/db/schema';
import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import {
  PAGE_LIMIT,
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../utils';
import { notificationGroupKey } from './notificationGroups';
import { needsAction } from './notificationReadState';
import { hasVisibleSource } from './notificationVisibility';
import { PROCESS_ANNOUNCEMENT_VERB } from './processAnnouncementSeen';

export interface ListNotificationsInput {
  authUserId: string;
  limit?: number;
  cursor?: string | null;
  filter?: NotificationListFilter;
}

export type NotificationListFilter = 'all' | 'unread' | 'action';

export interface NotificationActor {
  id: string;
  name: string;
  avatarImage: { id: string; name: string } | null;
}

export interface NotificationSubjectImage {
  kind: 'cover' | 'logo';
  image: { id: string; name: string };
}

// The rows of a group, newest first: ids[0] is the row the list shows.
// actorCount counts distinct actors; faces holds the newest two.
export interface NotificationGroup {
  ids: string[];
  actorCount: number;
  faces: NotificationActor[];
}

// The actor and the subject image are read live, so a renamed actor, a new
// avatar or a new cover shows on old rows.
export type NotificationListItem = Notification & {
  activity: Activity;
  actor: NotificationActor | null;
  subjectImage: NotificationSubjectImage | null;
  group: NotificationGroup | null;
};

const GROUP_FACES = 2;

// A decision, process instance or proposal target shows the decision's cover.
// A profile target shows the profile's logo.
const PROFILE_TARGET = 'profile';
const subjectProfiles = alias(profiles, 'subject_profiles');
const subjectImages = alias(objectsInStorage, 'subject_images');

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

  const newestFirst = sql`order by ${notifications.createdAt} desc, ${notifications.id} desc`;
  const groups = db.$with('notification_groups').as(
    db
      .select({
        leadId:
          sql<string>`(array_agg(${notifications.id} ${newestFirst}))[1]`.as(
            'lead_id',
          ),
        ids: sql<string[]>`array_agg(${notifications.id} ${newestFirst})`.as(
          'ids',
        ),
        actorIds: sql<
          Array<string | null>
        >`array_agg(${activities.actorId} ${newestFirst})`.as('actor_ids'),
      })
      .from(notifications)
      .innerJoin(activities, eq(notifications.activityId, activities.id))
      .where(
        and(
          eq(notifications.authUserId, authUserId),
          hasVisibleSource(),
          // A seen-marker for a modal, with nothing for the feed to render.
          ne(activities.verb, PROCESS_ANNOUNCEMENT_VERB),
          getFilterCondition(filter),
        ),
      )
      .groupBy(notificationGroupKey()),
  );

  const rows = await db
    .with(groups)
    .select({
      groupIds: groups.ids,
      groupActorIds: groups.actorIds,
      notification: notifications,
      activity: activities,
      actorId: profiles.id,
      actorName: profiles.name,
      avatarId: objectsInStorage.id,
      avatarName: objectsInStorage.name,
      subjectImageId: subjectImages.id,
      subjectImageName: subjectImages.name,
    })
    .from(groups)
    .innerJoin(notifications, eq(notifications.id, groups.leadId))
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .leftJoin(profiles, eq(profiles.id, activities.actorId))
    .leftJoin(objectsInStorage, eq(objectsInStorage.id, profiles.avatarImageId))
    .leftJoin(
      proposals,
      and(
        eq(activities.targetType, 'proposal'),
        eq(proposals.id, activities.targetId),
      ),
    )
    // An equality on one coalesced key keeps each join a primary-key lookup.
    .leftJoin(
      processInstances,
      eq(
        processInstances.id,
        sql`coalesce(${proposals.processInstanceId}, case when ${activities.targetType} = 'processInstance' then ${activities.targetId} end)`,
      ),
    )
    .leftJoin(
      subjectProfiles,
      eq(
        subjectProfiles.id,
        sql`coalesce(${processInstances.profileId}, case when ${activities.targetType} in ('decision', ${PROFILE_TARGET}) then ${activities.targetId} end)`,
      ),
    )
    .leftJoin(
      subjectImages,
      eq(
        subjectImages.id,
        sql`case when ${activities.targetType} = ${PROFILE_TARGET} then ${subjectProfiles.avatarImageId} else ${subjectProfiles.headerImageId} end`,
      ),
    )
    .where(
      and(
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

  const faceIdsByLead = new Map(
    page.map(({ notification, groupIds, groupActorIds }) => [
      notification.id,
      groupIds.length > 1 ? distinctActorIds(groupActorIds) : [],
    ]),
  );
  const faces = await getFaces(
    [...faceIdsByLead.values()].flatMap((ids) => ids.slice(0, GROUP_FACES)),
  );

  return {
    items: page.map(
      ({
        groupIds,
        notification,
        activity,
        actorId,
        actorName,
        avatarId,
        avatarName,
        subjectImageId,
        subjectImageName,
      }) => {
        const actorIds = faceIdsByLead.get(notification.id) ?? [];
        return {
          ...notification,
          activity,
          group:
            groupIds.length > 1
              ? {
                  ids: groupIds,
                  actorCount: actorIds.length,
                  faces: actorIds
                    .slice(0, GROUP_FACES)
                    .flatMap((id) => faces.get(id) ?? []),
                }
              : null,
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
          subjectImage:
            subjectImageId && subjectImageName
              ? {
                  kind:
                    activity.targetType === PROFILE_TARGET ? 'logo' : 'cover',
                  image: { id: subjectImageId, name: subjectImageName },
                }
              : null,
        };
      },
    ),
    next,
  };
};

const distinctActorIds = (actorIds: Array<string | null>): string[] => [
  ...new Set(actorIds.flatMap((id) => (id ? [id] : []))),
];

const getFaces = async (
  profileIds: string[],
): Promise<Map<string, NotificationActor>> => {
  if (profileIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({
      id: profiles.id,
      name: profiles.name,
      avatarId: objectsInStorage.id,
      avatarName: objectsInStorage.name,
    })
    .from(profiles)
    .leftJoin(objectsInStorage, eq(objectsInStorage.id, profiles.avatarImageId))
    .where(inArray(profiles.id, profileIds));

  return new Map(
    rows.map(({ id, name, avatarId, avatarName }) => [
      id,
      {
        id,
        name,
        avatarImage:
          avatarId && avatarName ? { id: avatarId, name: avatarName } : null,
      },
    ]),
  );
};

const getFilterCondition = (filter: NotificationListFilter) => {
  switch (filter) {
    case 'unread':
      return isNull(notifications.readAt);
    case 'action':
      return needsAction();
    case 'all':
      return undefined;
    default:
      filter satisfies never;
      return undefined;
  }
};
