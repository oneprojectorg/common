import { type NotificationListItem } from '@op/common';
import { getNotificationView } from '@op/common/client';

import {
  type NotificationEncoded,
  notificationEncoder,
} from '../../encoders/notifications';
import type { TContextWithLogger } from '../../types';

// Never throws: the list procedure's .output() would turn one bad row into a
// failed page, so an unreadable row is dropped and logged instead.
export const toNotificationItem = (
  row: NotificationListItem,
  logger: TContextWithLogger['logger'],
): NotificationEncoded | null => {
  const { activity } = row;
  const view = getNotificationView(activity.verb);
  const read = view?.read(activity.snapshot) ?? null;

  if (!read) {
    logger.warn('Dropped a notification the bell cannot render', {
      notificationId: row.id,
      verb: activity.verb,
      reason: view ? 'snapshot' : 'verb',
    });
    return null;
  }

  const item = notificationEncoder.safeParse({
    id: row.id,
    category: row.category,
    actionRequired: row.actionRequired,
    seenAt: row.seenAt,
    readAt: row.readAt,
    resolvedAt: row.resolvedAt,
    createdAt: row.createdAt,
    verb: activity.verb,
    snapshot: read.snapshot,
    href: read.href,
    actor: view?.namesActor ? row.actor : null,
    subjectImage: view?.namesActor ? null : row.subjectImage,
    group: row.group && {
      ...row.group,
      faces: view?.namesActor ? row.group.faces : [],
    },
    activity: {
      id: activity.id,
      actorId: activity.actorId,
      objectType: activity.objectType,
      objectId: activity.objectId,
      targetType: activity.targetType,
      targetId: activity.targetId,
      createdAt: activity.createdAt,
    },
  });

  if (!item.success) {
    logger.warn('Dropped a notification the bell cannot render', {
      notificationId: row.id,
      verb: activity.verb,
      reason: 'encoder',
    });
    return null;
  }

  return item.data;
};
