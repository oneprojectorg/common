'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { getPublicUrl } from '@/utils';
import { getAvatarImageProps } from '@/utils/getAvatarImageProps';
import { trpc } from '@op/api/client';
import type { NotificationEncoded } from '@op/api/encoders';
import { PAGE_LIMIT } from '@op/common/client';
import { useRelativeTime } from '@op/hooks';
import { Avatar, AvatarFallback, AvatarImage } from '@op/sense/Avatar';
import { Button } from '@op/sense/Button';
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
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { Skeleton } from '@op/sense/Skeleton';
import { cn } from '@op/sense/lib/utils';
import { Suspense, useEffect, useRef, useState } from 'react';
import { LuBell, LuBellOff } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import ErrorBoundary from '../ErrorBoundary';
import { NotificationRowContent } from './notificationRows';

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
        <NotificationItems items={unread.items} onNavigate={onNavigate} />
      ) : (
        <Suspense fallback={<NotificationRowsSkeleton />}>
          <RecentNotifications onNavigate={onNavigate} />
        </Suspense>
      )}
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

  return <NotificationItems items={recent.items} onNavigate={onNavigate} />;
};

const NotificationItems = ({
  items,
  onNavigate,
}: {
  items: NotificationEncoded[];
  onNavigate: () => void;
}) => {
  const markRead = trpc.notifications.markRead.useMutation();

  return (
    <ul className="flex max-h-96 flex-col overflow-y-auto">
      {items.map((notification) => (
        <NotificationRow
          key={notification.id}
          notification={notification}
          onOpen={() => {
            if (!notification.readAt) {
              markRead.mutate({ ids: [notification.id] });
            }
            onNavigate();
          }}
        />
      ))}
    </ul>
  );
};

const NotificationRow = ({
  notification,
  onOpen,
}: {
  notification: NotificationEncoded;
  onOpen: () => void;
}) => {
  const timestamp = notification.createdAt ?? notification.activity.createdAt;
  const relativeTime = useRelativeTime(timestamp ?? new Date());
  const t = useTranslations('notifications');
  const content = (
    <>
      <span
        aria-hidden
        className={
          notification.readAt
            ? 'invisible size-2 flex-none self-center rounded-full'
            : 'size-2 flex-none self-center rounded-full bg-primary'
        }
      />
      <NotificationMedia
        actor={notification.actor}
        subjectImage={notification.subjectImage}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {!notification.readAt && (
          <span className="sr-only">{t('unreadRowLabel')}</span>
        )}
        <NotificationRowContent notification={notification} />
      </div>
      <span className="flex-none self-start text-label text-muted-foreground">
        {relativeTime}
      </span>
    </>
  );

  if (!notification.href) {
    return (
      <li className="flex gap-3 border-b border-border px-4 py-3 transition-colors duration-600 last:border-b-0 has-data-[fresh=true]:bg-accent motion-reduce:transition-none">
        {content}
      </li>
    );
  }

  return (
    <li className="border-b border-border last:border-b-0">
      <Link
        href={notification.href}
        onClick={onOpen}
        className="flex gap-3 px-4 py-3 hover:bg-muted focus-visible:bg-muted"
      >
        {content}
      </Link>
    </li>
  );
};

// The row text already names the actor or the subject, so the media stays
// decorative.
const NotificationMedia = ({
  actor,
  subjectImage,
}: {
  actor: NotificationEncoded['actor'];
  subjectImage: NotificationEncoded['subjectImage'];
}) => {
  if (!actor && subjectImage) {
    const shape = subjectImage.kind === 'cover' ? 'rounded-sm' : 'rounded-full';

    return (
      <Avatar aria-hidden className={cn('flex-none self-center', shape)}>
        <AvatarImage
          {...getAvatarImageProps(getPublicUrl(subjectImage.image.name))}
          alt=""
          className={shape}
        />
        <AvatarFallback className={shape} />
      </Avatar>
    );
  }

  if (!actor) {
    return (
      <span
        aria-hidden
        className="flex size-8 flex-none items-center justify-center self-center rounded-md border border-border"
      >
        <LuBell className="size-4 text-muted-foreground" />
      </span>
    );
  }

  return (
    <ProfileAvatar
      name={actor.name}
      {...getAvatarImageProps(getPublicUrl(actor.avatarImage?.name))}
      alt=""
      className="flex-none self-center"
    />
  );
};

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
