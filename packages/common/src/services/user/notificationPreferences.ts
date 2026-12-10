import { type SQL, db, eq, inArray, sql } from '@op/db/client';
import {
  type NotificationCategory,
  type NotificationChannel,
  type StoredNotificationPreferences,
  users,
} from '@op/db/schema';
import { z } from 'zod';

import { NotFoundError } from '../../utils/error';

export const NOTIFICATION_CATEGORIES = [
  'proposalsAndComments',
  'thingsYouFollow',
  'processUpdates',
  'relationshipRequests',
] as const satisfies ReadonlyArray<NotificationCategory>;

export const NOTIFICATION_CHANNELS = [
  'email',
  'sms',
  'inApp',
] as const satisfies ReadonlyArray<NotificationChannel>;

export type ChannelPreferences = Record<NotificationChannel, boolean>;
export type NotificationPreferences = Record<
  NotificationCategory,
  ChannelPreferences
>;

const channelPatchSchema = z
  .object({ email: z.boolean(), sms: z.boolean(), inApp: z.boolean() })
  .partial();

export const notificationPreferencesPatchSchema = z
  .object({
    proposalsAndComments: channelPatchSchema,
    thingsYouFollow: channelPatchSchema,
    processUpdates: channelPatchSchema,
    relationshipRequests: channelPatchSchema,
  })
  .partial();

export type NotificationPreferencesPatch = z.infer<
  typeof notificationPreferencesPatchSchema
>;

const allChannelsOn = (): ChannelPreferences => ({
  email: true,
  sms: true,
  inApp: true,
});

const byCategory = <T>(
  make: (category: NotificationCategory) => T,
): Record<NotificationCategory, T> => ({
  proposalsAndComments: make('proposalsAndComments'),
  thingsYouFollow: make('thingsYouFollow'),
  processUpdates: make('processUpdates'),
  relationshipRequests: make('relationshipRequests'),
});

export const resolveNotificationPreferences = (
  stored: StoredNotificationPreferences | null | undefined,
): NotificationPreferences =>
  byCategory((category) => ({ ...allChannelsOn(), ...stored?.[category] }));

const mergeIntoStored = (patch: NotificationPreferencesPatch): SQL =>
  NOTIFICATION_CATEGORIES.reduce<SQL>(
    (merged, category) => {
      const channels = Object.fromEntries(
        Object.entries(patch[category] ?? {}).filter(
          ([, enabled]) => typeof enabled === 'boolean',
        ),
      );
      if (Object.keys(channels).length === 0) {
        return merged;
      }
      return sql`${merged} || jsonb_build_object(${category}::text, coalesce(${users.notificationPreferences} -> ${category}::text, '{}'::jsonb) || ${JSON.stringify(channels)}::jsonb)`;
    },
    sql`coalesce(${users.notificationPreferences}, '{}'::jsonb)`,
  );

export const getNotificationPreferences = async ({
  authUserId,
}: {
  authUserId: string;
}): Promise<NotificationPreferences> => {
  const [row] = await db
    .select({ notificationPreferences: users.notificationPreferences })
    .from(users)
    .where(eq(users.authUserId, authUserId))
    .limit(1);

  if (!row) {
    throw new NotFoundError('User not found');
  }

  return resolveNotificationPreferences(row.notificationPreferences);
};

/**
 * Drops the recipients who turned this category's channel off in settings.
 *
 * Every notification sender calls this where its recipient list is final.
 * The email and SMS senders leave receipts of a member's own action,
 * moderation alerts, and invites ungated on purpose. A recipient without a users row keeps the default
 * (every channel on), matching resolveNotificationPreferences.
 */
export const filterByNotificationPreference = async <
  T extends { authUserId: string },
>({
  recipients,
  category,
  channel,
}: {
  recipients: ReadonlyArray<T>;
  category: NotificationCategory;
  channel: NotificationChannel;
}): Promise<Array<T>> => {
  if (recipients.length === 0) {
    return [];
  }

  const authUserIds = [
    ...new Set(recipients.map(({ authUserId }) => authUserId)),
  ];
  const rows = await db
    .select({
      authUserId: users.authUserId,
      notificationPreferences: users.notificationPreferences,
    })
    .from(users)
    .where(inArray(users.authUserId, authUserIds));

  const enabledById = new Map(
    rows.map((row) => [
      row.authUserId,
      resolveNotificationPreferences(row.notificationPreferences)[category][
        channel
      ],
    ]),
  );

  return recipients.filter(
    ({ authUserId }) => enabledById.get(authUserId) ?? true,
  );
};

export const updateNotificationPreferences = async ({
  authUserId,
  patch,
}: {
  authUserId: string;
  patch: NotificationPreferencesPatch;
}): Promise<NotificationPreferences> => {
  const [updated] = await db
    .update(users)
    .set({ notificationPreferences: mergeIntoStored(patch) })
    .where(eq(users.authUserId, authUserId))
    .returning({ notificationPreferences: users.notificationPreferences });

  if (!updated) {
    throw new NotFoundError('User not found');
  }

  return resolveNotificationPreferences(updated.notificationPreferences);
};
