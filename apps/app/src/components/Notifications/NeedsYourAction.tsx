'use client';

import { useFeatureFlagStatus } from '@/hooks/useFeatureFlag';
import { trpc } from '@op/api/client';
import { buttonVariants } from '@op/sense/Button';
import {
  NotificationPanel,
  NotificationPanelHeader,
} from '@op/sense/NotificationPanel';
import { cn } from '@op/sense/lib/utils';
import { Suspense } from 'react';

import { Link, useTranslations } from '@/lib/i18n';

import ErrorBoundary from '@/components/ErrorBoundary';

import { NotificationItems } from './NotificationRow';

const HOME_ACTIONS_LIMIT = 3;

export const NeedsYourAction = () => {
  const isEnabled = useFeatureFlagStatus('activity-app-notifications-ui');

  if (!isEnabled) {
    return null;
  }

  return (
    <ErrorBoundary fallback={null}>
      <Suspense fallback={null}>
        <ActionList />
      </Suspense>
    </ErrorBoundary>
  );
};

const ActionList = () => {
  const t = useTranslations('notifications');
  const tShared = useTranslations();
  const [[{ count }, { items }]] = trpc.useSuspenseQueries((queries) => [
    queries.notifications.actionCount(),
    queries.notifications.list({
      filter: 'action',
      limit: HOME_ACTIONS_LIMIT,
    }),
  ]);

  if (items.length === 0) {
    return null;
  }

  return (
    <NotificationPanel>
      <NotificationPanelHeader title={t('needsActionHeading')} count={count} />
      <div className="overflow-hidden rounded-lg border border-border">
        <NotificationItems items={items} variant="wide" />
        {count > HOME_ACTIONS_LIMIT && (
          <Link
            href="/notifications?tab=action"
            className={cn(
              buttonVariants({ variant: 'ghost' }),
              'w-full rounded-none border-t border-border bg-muted',
            )}
          >
            {tShared('See all')}
          </Link>
        )}
      </div>
    </NotificationPanel>
  );
};
