'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { trpc } from '@op/api/client';
import type { NotificationEncoded } from '@op/api/encoders';
import { PAGE_LIMIT } from '@op/common/client';
import { Button, buttonVariants } from '@op/sense/Button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '@op/sense/Popover';
import { Separator } from '@op/sense/Separator';
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense, useEffect, useRef, useState } from 'react';
import { LuBell, LuBellOff } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import ErrorBoundary from '../ErrorBoundary';
import { NotificationItems } from '../Notifications/NotificationRow';

// Realtime refreshes the bell; this poll only covers a broadcast missed while
// the socket was reconnecting, since Supabase Realtime does not replay.
const UNSEEN_POLL_INTERVAL_MS = 5 * 60 * 1000;
const RECENT_FALLBACK_LIMIT = 5;

export const NotificationsMenu = () => {
  const t = useTranslations('notifications');
  const [isOpen, setIsOpen] = useState(false);
  const isEnabled = useFeatureFlag('activity-app-notifications-ui');
  const utils = trpc.useUtils();
  const { data } = trpc.notifications.unseenCount.useQuery(undefined, {
    enabled: isEnabled,
    refetchInterval: UNSEEN_POLL_INTERVAL_MS,
  });
  const markSeen = trpc.notifications.markSeen.useMutation();
  const unseenCount = data?.count ?? 0;
  const seenWriteFailed = useRef(false);

  // Also covers a count that lands while the popover is already open. After a
  // failed write it waits for the next open, so a failing server cannot loop.
  useEffect(() => {
    if (isOpen && unseenCount > 0 && !seenWriteFailed.current) {
      utils.notifications.unseenCount.setData(undefined, { count: 0 });
      markSeen.mutate(undefined, {
        onError: () => {
          seenWriteFailed.current = true;
          void utils.notifications.unseenCount.invalidate();
        },
      });
    }
  }, [isOpen, unseenCount, utils, markSeen.mutate]);

  const onOpenChange = (open: boolean) => {
    if (open) {
      seenWriteFailed.current = false;
    }
    setIsOpen(open);
  };

  if (!isEnabled) {
    return null;
  }

  return (
    <Popover open={isOpen} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="icon"
            aria-label={
              unseenCount > 0
                ? t('openLabelWithCount', { count: unseenCount })
                : t('openLabel')
            }
            className="relative"
          />
        }
      >
        <LuBell className="size-4 text-muted-foreground" />
        <UnseenBadge count={unseenCount} />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-105 max-w-(--available-width) p-0"
      >
        <ErrorBoundary
          fallback={
            <p className="px-4 py-6 text-center text-muted-foreground">
              {t('loadError')}
            </p>
          }
        >
          <Suspense fallback={<NotificationListSkeleton />}>
            <NotificationList onNavigate={() => setIsOpen(false)} />
          </Suspense>
        </ErrorBoundary>
      </PopoverContent>
    </Popover>
  );
};

const UnseenBadge = ({ count }: { count: number }) => {
  const t = useTranslations('notifications');

  return (
    <span aria-live="polite">
      {count > 0 && (
        <span className="absolute -end-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-label text-primary-foreground">
          <span aria-hidden>{count > 9 ? '9+' : count}</span>
          <span className="sr-only">{t('unseenCountLabel', { count })}</span>
        </span>
      )}
    </span>
  );
};

const NotificationList = ({ onNavigate }: { onNavigate: () => void }) => {
  const t = useTranslations('notifications');
  const [unread] = trpc.notifications.list.useSuspenseQuery({
    filter: 'unread',
    limit: PAGE_LIMIT.lg,
  });
  const [{ count: unreadCount }] =
    trpc.notifications.unreadCount.useSuspenseQuery();
  const markAllRead = trpc.notifications.markAllRead.useMutation();

  return (
    <div className="flex w-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
        <PopoverTitle className="text-title">{t('panelTitle')}</PopoverTitle>
        {unreadCount > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => markAllRead.mutate()}
            loading={markAllRead.isPending}
          >
            {t('markAllReadAction')}
          </Button>
        )}
      </div>
      {unread.items.length > 0 ? (
        <PopoverItems items={unread.items} onNavigate={onNavigate} />
      ) : (
        <Suspense fallback={<NotificationRowsSkeleton />}>
          <RecentNotifications onNavigate={onNavigate} />
        </Suspense>
      )}
      <Separator />
      <div className="flex h-12 items-center justify-center">
        <Link
          href="/notifications"
          onClick={onNavigate}
          className={buttonVariants({ variant: 'link', size: 'sm' })}
        >
          {t('seeAllAction')}
        </Link>
      </div>
    </div>
  );
};

const RecentNotifications = ({ onNavigate }: { onNavigate: () => void }) => {
  const t = useTranslations('notifications');
  const [recent] = trpc.notifications.list.useSuspenseQuery({
    limit: RECENT_FALLBACK_LIMIT,
  });

  if (recent.items.length === 0) {
    return (
      <Empty className="gap-2 px-6 py-7">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LuBellOff />
          </EmptyMedia>
          <EmptyTitle>{t('emptyTitle')}</EmptyTitle>
          <EmptyDescription className="text-label">
            {t('emptyDescription')}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return <PopoverItems items={recent.items} onNavigate={onNavigate} />;
};

const PopoverItems = ({
  items,
  onNavigate,
}: {
  items: NotificationEncoded[];
  onNavigate: () => void;
}) => (
  <NotificationItems
    items={items}
    variant="compact"
    onNavigate={onNavigate}
    className="max-h-96 overflow-y-auto"
  />
);

const NotificationRowsSkeleton = () => (
  <div className="flex flex-col gap-3 px-4 py-3">
    <Skeleton className="h-10 w-full" />
    <Skeleton className="h-10 w-full" />
  </div>
);

const NotificationListSkeleton = () => (
  <div className="flex flex-col gap-3 px-4 py-3">
    <Skeleton className="h-5 w-32" />
    <Skeleton className="h-10 w-full" />
    <Skeleton className="h-10 w-full" />
  </div>
);
