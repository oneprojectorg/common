'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useRequiredUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { ProcessStatus } from '@op/api/encoders';
import { PAGE_LIMIT, nextCursor } from '@op/common/client';
import { match } from '@op/core';
import { useInfiniteScroll } from '@op/hooks';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { Skeleton } from '@op/sense/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import { useQueryState } from 'nuqs';
import { Fragment, type ReactNode, Suspense } from 'react';
import { LuLeaf } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import ErrorBoundary from '@/components/ErrorBoundary';

import { DecisionListItem } from '../DecisionListItem';
import { FirstProcessCard } from '../FirstProcess/FirstProcessCard';

const DecisionListItemSkeleton = () => (
  <div className="flex flex-col gap-4 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between sm:rounded-none sm:border-0">
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-5 w-16 rounded" />
      </div>
      <div className="flex items-center gap-1">
        <Skeleton className="size-4 rounded" />
        <Skeleton className="h-3.5 w-24" />
      </div>
    </div>
    <div className="flex items-center gap-12">
      <div className="flex flex-col items-center gap-1">
        <Skeleton className="h-5 w-6" />
        <Skeleton className="h-3.5 w-16" />
      </div>
      <div className="flex flex-col items-center gap-1">
        <Skeleton className="h-5 w-6" />
        <Skeleton className="h-3.5 w-14" />
      </div>
    </div>
  </div>
);

const DecisionsListSkeleton = () => (
  <div className="flex flex-col gap-4">
    {Array.from({ length: 3 }).map((_, i) => (
      <DecisionListItemSkeleton key={i} />
    ))}
  </div>
);

// Matches the tab bar of `AllDecisionsTabs` (line `TabsList`, `h-12`, under a
// `border-b`, `gap-4` to the panel) so the list skeleton does not move when the
// tabs replace it.
const AllDecisionsSkeleton = () => (
  <div className="flex flex-col gap-4">
    <div className="border-b">
      <div className="flex h-12 items-center gap-1">
        <Skeleton className="mx-3 h-4 w-12" />
        <Skeleton className="mx-3 h-4 w-20" />
      </div>
    </div>
    <DecisionsListSkeleton />
  </div>
);

const DecisionsListSuspense = ({
  status,
  ownerProfileId,
  emptyState,
}: {
  status: ProcessStatus[];
  ownerProfileId?: string;
  emptyState: ReactNode;
}) => {
  const [{ pages }, { fetchNextPage, hasNextPage, isFetchingNextPage }] =
    trpc.decision.listDecisionProfiles.useSuspenseInfiniteQuery(
      {
        limit: PAGE_LIMIT.md,
        status,
        ownerProfileId,
      },
      {
        getNextPageParam: nextCursor,
      },
    );

  const { ref, shouldShowTrigger } = useInfiniteScroll(fetchNextPage, {
    hasNextPage,
    isFetchingNextPage,
    threshold: 0.1,
    rootMargin: '100px',
  });

  const paginatedItems = pages.flatMap((page) => page.items);

  if (paginatedItems.length === 0) {
    return emptyState;
  }

  return (
    <div className="flex flex-col gap-4">
      {paginatedItems.map((item, index) => (
        <Fragment key={item.id}>
          <DecisionListItem item={item} />
          {index < paginatedItems.length - 1 && (
            <hr className="hidden sm:block" />
          )}
        </Fragment>
      ))}
      {shouldShowTrigger && (
        <div ref={ref} className="flex justify-center py-4">
          {isFetchingNextPage ? <DecisionListItemSkeleton /> : null}
        </div>
      )}
    </div>
  );
};

const AllDecisionsTabs = () => {
  const t = useTranslations('decisions');
  const { user } = useRequiredUser();
  const [tab, setTab] = useQueryState('tab');
  const canCreate = useFeatureFlag('new_process_admin_enabled');
  // The creator's individual profile owns a draft, even when they act as an org.
  const ownerProfileId = user.profileId ?? undefined;

  const [[{ items: drafts }, { items: active }, firstProcessPrompt]] =
    trpc.useSuspenseQueries((q) => [
      q.decision.listDecisionProfiles({
        limit: 1,
        status: [ProcessStatus.DRAFT],
        ownerProfileId,
      }),
      q.decision.listDecisionProfiles({
        limit: 1,
        status: [ProcessStatus.PUBLISHED],
      }),
      q.decision.getFirstProcessPrompt(),
    ]);

  const hasDrafts = drafts.length > 0;
  // Someone who has never run a process gets a Drafts tab that invites them to start one.
  const showsFirstProcess =
    !hasDrafts && canCreate && firstProcessPrompt.isEligible;
  const hasDraftsTab = hasDrafts || showsFirstProcess;
  // With nothing active, open on whatever the Drafts tab has to offer.
  const defaultTab = active.length === 0 && hasDraftsTab ? 'drafts' : 'active';
  const selectedTab = match(tab, {
    active: 'active',
    completed: 'completed',
    drafts: () => (hasDraftsTab ? 'drafts' : defaultTab),
    _: defaultTab,
  });

  return (
    <Tabs
      value={selectedTab}
      onValueChange={(value) => {
        setTab(value === defaultTab ? null : String(value));
      }}
      className="gap-4"
    >
      <div className="border-b">
        <TabsList variant="line">
          <TabsTrigger value="active">{t('activeFilter')}</TabsTrigger>
          <TabsTrigger value="completed">
            {t('review.statusCompleted')}
          </TabsTrigger>
          {hasDraftsTab && (
            <TabsTrigger value="drafts">{t('draftsFilter')}</TabsTrigger>
          )}
        </TabsList>
      </div>
      <TabsContent value="active">
        <Suspense fallback={<DecisionsListSkeleton />}>
          <DecisionsListSuspense
            status={[ProcessStatus.PUBLISHED]}
            emptyState={
              <ProcessListEmpty
                title={t('processList.noActiveTitle')}
                description={t('processList.noActiveDescription')}
              />
            }
          />
        </Suspense>
      </TabsContent>
      <TabsContent value="completed">
        <Suspense fallback={<DecisionsListSkeleton />}>
          <DecisionsListSuspense
            status={[ProcessStatus.COMPLETED]}
            emptyState={
              <ProcessListEmpty
                title={t('processList.noCompletedTitle')}
                description={t('processList.noCompletedDescription')}
              />
            }
          />
        </Suspense>
      </TabsContent>
      {hasDraftsTab && (
        <TabsContent value="drafts" className="pt-2">
          {showsFirstProcess ? (
            <FirstProcessCard />
          ) : (
            <Suspense fallback={<DecisionsListSkeleton />}>
              <DecisionsListSuspense
                status={[ProcessStatus.DRAFT]}
                ownerProfileId={ownerProfileId}
                // Not reached: the tab shows only with a draft to list.
                emptyState={null}
              />
            </Suspense>
          )}
        </TabsContent>
      )}
    </Tabs>
  );
};

const ProcessListEmpty = ({
  title,
  description,
}: {
  title: string;
  description: string;
}) => (
  <Empty className="py-12">
    <EmptyHeader>
      <EmptyMedia variant="icon">
        <LuLeaf className="size-6" />
      </EmptyMedia>
      <EmptyTitle render={<h2 />}>{title}</EmptyTitle>
      <EmptyDescription>{description}</EmptyDescription>
    </EmptyHeader>
  </Empty>
);

export const AllDecisions = () => {
  const t = useTranslations();
  const { user } = useRequiredUser();

  return (
    <ErrorBoundary fallback={<div>{t('decisions.decisionsLoadError')}</div>}>
      <Suspense fallback={<AllDecisionsSkeleton />}>
        <AllDecisionsTabs key={user.currentProfile?.id} />
      </Suspense>
    </ErrorBoundary>
  );
};
