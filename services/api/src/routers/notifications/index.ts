import {
  getActionNotificationCount,
  getIndividualProfileId,
  getNotificationChannels,
  getUnreadNotificationCount,
  getUnseenNotificationCount,
  hasSeenProcessAnnouncement,
  listNotifications,
  listOwnActivity,
  markAllNotificationsRead,
  markAllNotificationsSeen,
  markNotificationsRead,
  markProcessAnnouncementSeen,
} from '@op/common';
import { PAGE_LIMIT, paginated } from '@op/common/client';
import { z } from 'zod';

import {
  notificationEncoder,
  ownActivityEncoder,
} from '../../encoders/notifications';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { toNotificationItem } from './toNotificationItem';

export const notificationsRouter = router({
  list: networkAuthenticatedProcedure()
    .input(
      z.object({
        limit: z.number().int().min(1).max(PAGE_LIMIT.max).optional(),
        cursor: z.string().nullish(),
        filter: z.enum(['all', 'unread', 'action']).optional(),
      }),
    )
    .output(paginated(notificationEncoder))
    .query(async ({ ctx, input }) => {
      ctx.registerQueryChannels(
        getNotificationChannels({ authUserIds: [ctx.user.id] }),
      );
      const { items, next } = await listNotifications({
        authUserId: ctx.user.id,
        limit: input.limit ?? PAGE_LIMIT.md,
        cursor: input.cursor,
        filter: input.filter,
      });

      return {
        items: items.flatMap(
          (row) => toNotificationItem(row, ctx.logger) ?? [],
        ),
        next,
      };
    }),

  ownActivity: networkAuthenticatedProcedure()
    .input(
      z.object({
        limit: z.number().int().min(1).max(PAGE_LIMIT.max).optional(),
        cursor: z.string().nullish(),
      }),
    )
    .output(paginated(ownActivityEncoder))
    .query(async ({ ctx, input }) =>
      listOwnActivity({
        profileId: await getIndividualProfileId(ctx.user.id),
        limit: input.limit ?? PAGE_LIMIT.sm,
        cursor: input.cursor,
      }),
    ),

  unreadCount: networkAuthenticatedProcedure()
    .output(z.object({ count: z.number().int() }))
    .query(async ({ ctx }) => {
      ctx.registerQueryChannels(
        getNotificationChannels({ authUserIds: [ctx.user.id] }),
      );
      return {
        count: await getUnreadNotificationCount({ authUserId: ctx.user.id }),
      };
    }),

  actionCount: networkAuthenticatedProcedure()
    .output(z.object({ count: z.number().int() }))
    .query(async ({ ctx }) => {
      ctx.registerQueryChannels(
        getNotificationChannels({ authUserIds: [ctx.user.id] }),
      );
      return {
        count: await getActionNotificationCount({ authUserId: ctx.user.id }),
      };
    }),

  unseenCount: networkAuthenticatedProcedure()
    .output(z.object({ count: z.number().int() }))
    .query(async ({ ctx }) => {
      ctx.registerQueryChannels(
        getNotificationChannels({ authUserIds: [ctx.user.id] }),
      );
      return {
        count: await getUnseenNotificationCount({ authUserId: ctx.user.id }),
      };
    }),

  markSeen: networkAuthenticatedProcedure()
    .output(z.object({ updated: z.number().int() }))
    .mutation(async ({ ctx }) => {
      const result = await markAllNotificationsSeen({
        authUserId: ctx.user.id,
      });
      ctx.registerMutationChannels(
        getNotificationChannels({ authUserIds: [ctx.user.id] }),
      );
      return result;
    }),

  markRead: networkAuthenticatedProcedure()
    .input(z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }))
    .output(z.object({ updated: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const result = await markNotificationsRead({
        authUserId: ctx.user.id,
        notificationIds: input.ids,
      });
      ctx.registerMutationChannels(
        getNotificationChannels({ authUserIds: [ctx.user.id] }),
      );
      return result;
    }),

  markAllRead: networkAuthenticatedProcedure()
    .output(z.object({ updated: z.number().int() }))
    .mutation(async ({ ctx }) => {
      const result = await markAllNotificationsRead({
        authUserId: ctx.user.id,
      });
      ctx.registerMutationChannels(
        getNotificationChannels({ authUserIds: [ctx.user.id] }),
      );
      return result;
    }),

  // Throwaway API: only the rows are meant to last. A verb definition on the
  // notification write path replaces these two.
  processAnnouncementSeen: networkAuthenticatedProcedure()
    .output(z.object({ seen: z.boolean() }))
    .query(async ({ ctx }) => ({
      seen: await hasSeenProcessAnnouncement({ authUserId: ctx.user.id }),
    })),

  markProcessAnnouncementSeen: networkAuthenticatedProcedure()
    .output(z.object({ seen: z.boolean() }))
    .mutation(async ({ ctx }) => {
      await markProcessAnnouncementSeen({ authUserId: ctx.user.id });

      return { seen: true };
    }),
});
