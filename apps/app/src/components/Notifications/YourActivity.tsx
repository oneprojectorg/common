'use client';

import { useFeatureFlagStatus } from '@/hooks/useFeatureFlag';
import { trpc } from '@op/api/client';
import type { OwnActivityEncoded } from '@op/api/encoders';
import { nextCursor } from '@op/common/client';
import { useRelativeTime } from '@op/hooks';
import { Button } from '@op/sense/Button';
import { Header2 } from '@op/sense/Header';
import type { ReactNode } from 'react';
import { Suspense, useId } from 'react';
import type { IconType } from 'react-icons';
import {
  LuBookmark,
  LuCheck,
  LuChevronDown,
  LuFileText,
  LuHeart,
} from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import ErrorBoundary from '@/components/ErrorBoundary';

type OwnActivityVerb = OwnActivityEncoded['verb'];

const PAGE_SIZE = 4;

const ICONS: Record<OwnActivityVerb, IconType> = {
  'proposal/followed': LuBookmark,
  'profile/followed': LuBookmark,
  'post/reaction-added': LuHeart,
  'proposal/submitted': LuFileText,
  'decision/joined': LuCheck,
};

export const YourActivity = () => {
  const isEnabled = useFeatureFlagStatus('activity-app-notifications-ui');

  if (!isEnabled) {
    return null;
  }

  return (
    <ErrorBoundary fallback={null}>
      <Suspense fallback={null}>
        <ActivityList />
      </Suspense>
    </ErrorBoundary>
  );
};

const ActivityList = () => {
  const t = useTranslations('notifications');
  const tShared = useTranslations();
  const listId = useId();
  const [{ pages }, { hasNextPage, fetchNextPage, isFetchingNextPage }] =
    trpc.notifications.ownActivity.useSuspenseInfiniteQuery(
      { limit: PAGE_SIZE },
      { getNextPageParam: nextCursor },
    );
  const items = pages.flatMap((page) => page.items);

  if (items.length === 0) {
    return null;
  }

  return (
    <section className="flex flex-col gap-4">
      <Header2 className="text-label font-normal">
        {t('yourActivityHeading')}
      </Header2>
      <div className="overflow-hidden rounded-lg border border-border">
        <ul id={listId} className="flex flex-col divide-y divide-border">
          {items.map((item) => (
            <ActivityRow key={item.id} item={item} />
          ))}
        </ul>
        {hasNextPage && (
          <Button
            variant="ghost"
            className="w-full rounded-none border-t border-border bg-muted"
            onClick={() => fetchNextPage()}
            loading={isFetchingNextPage}
            aria-controls={listId}
          >
            {tShared('shell.seeMoreAction')}
            <LuChevronDown />
          </Button>
        )}
      </div>
    </section>
  );
};

const ActivityRow = ({ item }: { item: OwnActivityEncoded }) => {
  const Icon = ICONS[item.verb];
  const relativeTime = useRelativeTime(item.createdAt ?? new Date(), {
    style: 'long',
  });

  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Icon aria-hidden className="size-5 flex-none text-muted-foreground" />
      <p
        dir="auto"
        className="min-w-0 flex-1 truncate ltr:text-left rtl:text-right"
      >
        <ActivitySentence item={item} />
      </p>
      <span className="flex-none text-label text-muted-foreground">
        {relativeTime}
      </span>
    </li>
  );
};

const ActivitySentence = ({ item }: { item: OwnActivityEncoded }) => {
  const t = useTranslations('notifications');
  const subject = (chunks: ReactNode) =>
    item.href ? (
      <Link href={item.href} className="text-primary hover:underline">
        <bdi>{chunks}</bdi>
      </Link>
    ) : (
      <bdi>{chunks}</bdi>
    );
  const values = { title: item.title, subject };

  switch (item.verb) {
    case 'proposal/followed':
    case 'profile/followed':
      return t.rich('ownFollowedSentence', values);
    case 'post/reaction-added':
      return t.rich('ownReactedSentence', values);
    case 'proposal/submitted':
      return t.rich('ownSubmittedSentence', {
        ...values,
        processName: item.context ?? '',
      });
    case 'decision/joined':
      return t.rich('ownJoinedSentence', values);
    default:
      item.verb satisfies never;
      return null;
  }
};
