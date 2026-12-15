'use client';

import { useFeatureFlagStatus } from '@/hooks/useFeatureFlag';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import type { NotificationEncoded } from '@op/api/encoders';
import { nextCursor } from '@op/common/client';
import { useInfiniteScroll, useMount } from '@op/hooks';
import { BadgeNumber } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { Header1, Header2 } from '@op/sense/Header';
import { Skeleton } from '@op/sense/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import { useFormatter } from 'next-intl';
import dynamic from 'next/dynamic';
import { notFound } from 'next/navigation';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { Suspense, useState } from 'react';
import { LuBellOff } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ListPageLayout } from '@/components/layout/ListPageLayout';

import { NotificationItems } from './NotificationRow';
import { type DayGroupLabel, groupByDay } from './groupByDay';

type NotificationFilter = (typeof FILTERS)[number];

const FILTERS = ['action', 'unread', 'all'] as const;

const SettingsModal = dynamic(
  () =>
    import('@/components/SettingsModal').then((module) => module.SettingsModal),
  { ssr: false },
);
const PAGE_SIZE = 12;

export const NotificationsPage = () => {
  const t = useTranslations('notifications');
  const tShared = useTranslations();
  const isEnabled = useFeatureFlagStatus('activity-app-notifications-ui');
  const { mounted } = useMount();

  if (isEnabled === false) {
    notFound();
  }

  return (
    <ListPageLayout>
      <div className="flex flex-col gap-2">
        <Header1 className="text-headline">{t('pageTitle')}</Header1>
        <p className="text-muted-foreground">{t('pageDescription')}</p>
      </div>
      {mounted && isEnabled ? (
        <APIErrorBoundary
          fallbacks={{
            default: ({ resetErrorBoundary }) => (
              <div className="flex flex-col items-center gap-2 py-6">
                <p className="text-muted-foreground">{t('loadError')}</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={resetErrorBoundary}
                >
                  {tShared('Try again')}
                </Button>
              </div>
            ),
          }}
        >
          <Suspense fallback={<InboxSkeleton />}>
            <Inbox />
          </Suspense>
        </APIErrorBoundary>
      ) : (
        <InboxSkeleton />
      )}
    </ListPageLayout>
  );
};

const Inbox = () => {
  const t = useTranslations('notifications');
  const [[{ count: actionCount }, { count: unreadCount }, latest]] =
    trpc.useSuspenseQueries((queries) => [
      queries.notifications.actionCount(),
      queries.notifications.unreadCount(),
      queries.notifications.list({ limit: 1 }),
    ]);
  const [landingFilter] = useState(() =>
    getLandingFilter({ actionCount, unreadCount }),
  );
  const [tab, setTab] = useQueryState('tab', parseAsStringLiteral(FILTERS));
  const markAllRead = trpc.notifications.markAllRead.useMutation();
  const filter = tab ?? landingFilter;

  if (latest.items.length === 0) {
    return <InboxEmpty filter="all" />;
  }

  return (
    <Tabs
      value={filter}
      onValueChange={(value) => {
        setTab(FILTERS.find((item) => item === value) ?? null);
      }}
      className="gap-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList aria-label={t('filterLabel')}>
          <TabsTrigger value="action">
            {t('needsActionTab')} <TabCount count={actionCount} />
          </TabsTrigger>
          <TabsTrigger value="unread">
            {t('unreadTab')} <TabCount count={unreadCount} />
          </TabsTrigger>
          <TabsTrigger value="all">{t('allTab')}</TabsTrigger>
        </TabsList>
        {unreadCount > 0 && (
          <Button
            variant="link"
            size="sm"
            onClick={() => markAllRead.mutate()}
            loading={markAllRead.isPending}
          >
            {t('markAllReadAction')}
          </Button>
        )}
      </div>
      {FILTERS.map((value) => (
        <TabsContent key={value} value={value}>
          <Suspense fallback={<FeedSkeleton />}>
            <Feed filter={value} />
          </Suspense>
        </TabsContent>
      ))}
    </Tabs>
  );
};

const TabCount = ({ count }: { count: number }) => (
  <span aria-live="polite" className="empty:hidden">
    {count > 0 && <BadgeNumber variant="secondary">{count}</BadgeNumber>}
  </span>
);

const Feed = ({ filter }: { filter: NotificationFilter }) => {
  const [{ pages }, { fetchNextPage, hasNextPage, isFetchingNextPage }] =
    trpc.notifications.list.useSuspenseInfiniteQuery(
      { filter, limit: PAGE_SIZE },
      { getNextPageParam: nextCursor },
    );
  const { ref, shouldShowTrigger } = useInfiniteScroll(fetchNextPage, {
    hasNextPage,
    isFetchingNextPage,
    rootMargin: '200px 0px',
  });
  const [now] = useState(() => new Date());
  const items = pages.flatMap((page) => page.items);

  if (items.length === 0) {
    return <InboxEmpty filter={filter} />;
  }

  const groups = groupByDay(
    items,
    (item) => getNotificationDate(item, now),
    now,
  );

  return (
    <div className="flex flex-col gap-7">
      {groups.map((group) => (
        <DayGroup key={group.key} label={group.label} items={group.items} />
      ))}
      {shouldShowTrigger && (
        <div ref={ref} aria-hidden>
          {isFetchingNextPage ? <FeedSkeleton rows={1} /> : null}
        </div>
      )}
    </div>
  );
};

const DayGroup = ({
  label,
  items,
}: {
  label: DayGroupLabel;
  items: NotificationEncoded[];
}) => {
  const t = useTranslations('notifications');
  const format = useFormatter();
  const heading =
    label.kind === 'today'
      ? t('todayGroup')
      : label.kind === 'yesterday'
        ? t('yesterdayGroup')
        : label.kind === 'thisWeek'
          ? t('thisWeekGroup')
          : format.dateTime(new Date(label.year, label.month, 1), {
              month: 'long',
              year: 'numeric',
            });

  return (
    <section aria-label={heading} className="flex flex-col gap-4">
      <Header2 className="text-title font-normal">{heading}</Header2>
      <div className="overflow-hidden rounded-lg border border-border">
        <NotificationItems items={items} variant="wide" />
      </div>
    </section>
  );
};

const EMPTY_COPY = {
  action: { title: 'actionEmptyTitle', description: 'actionEmptyDescription' },
  unread: { title: 'unreadEmptyTitle', description: 'unreadEmptyDescription' },
  all: { title: 'emptyTitle', description: 'emptyDescription' },
} as const;

const InboxEmpty = ({ filter }: { filter: NotificationFilter }) => {
  const t = useTranslations('notifications');
  const copy = EMPTY_COPY[filter];
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  return (
    <Empty className="rounded-lg border border-solid border-border px-6 py-10">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuBellOff />
        </EmptyMedia>
        <EmptyTitle>{t(copy.title)}</EmptyTitle>
        <EmptyDescription>{t(copy.description)}</EmptyDescription>
      </EmptyHeader>
      {filter === 'all' && (
        <EmptyContent>
          <Button
            variant="link"
            size="sm"
            onClick={() => setIsSettingsOpen(true)}
          >
            {t('manageNotificationsAction')}
          </Button>
          <SettingsModal
            open={isSettingsOpen}
            onOpenChange={setIsSettingsOpen}
            initialSection="notifications"
          />
        </EmptyContent>
      )}
    </Empty>
  );
};

const getLandingFilter = ({
  actionCount,
  unreadCount,
}: {
  actionCount: number;
  unreadCount: number;
}): NotificationFilter => {
  if (actionCount > 0) {
    return 'action';
  }
  if (unreadCount > 0) {
    return 'unread';
  }
  return 'all';
};

const getNotificationDate = (notification: NotificationEncoded, now: Date) => {
  const timestamp = notification.createdAt ?? notification.activity.createdAt;
  return timestamp ? new Date(timestamp) : now;
};

const InboxSkeleton = () => (
  <div className="flex flex-col gap-6">
    <Skeleton className="h-11 w-80 max-w-full rounded-lg" />
    <FeedSkeleton />
  </div>
);

const FeedSkeleton = ({ rows = 3 }: { rows?: number }) => (
  <div className="flex flex-col gap-3">
    {Array.from({ length: rows }, (_, index) => (
      <Skeleton key={index} className="h-18 w-full rounded-lg" />
    ))}
  </div>
);
