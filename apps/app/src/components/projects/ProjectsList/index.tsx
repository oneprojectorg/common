'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { PAGE_LIMIT, nextCursor } from '@op/common/client';
import { useInfiniteScroll } from '@op/hooks';
import { Skeleton } from '@op/sense/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import { toast } from '@op/sense/Toast';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ProjectListItem } from './ProjectListItem';
import { ProjectStatusFilter } from './ProjectStatusFilter';
import { ProjectsEmptyState } from './ProjectsEmptyState';

const PROJECT_TABS = ['yours', 'following', 'all'] as const;

type ProjectTab = (typeof PROJECT_TABS)[number];

/** Tabs with a backend. Add a tab here, and its query below, to enable it. */
const BUILT_PROJECT_TABS = ['all'] as const satisfies readonly ProjectTab[];

const TAB_LABEL_KEYS = {
  yours: 'yoursTab',
  following: 'followingTab',
  all: 'allTab',
} as const satisfies Record<ProjectTab, string>;

const ALL_STATUSES = 'all';

export const ProjectsList = () => (
  <Suspense fallback={<ProjectsListSkeleton />}>
    <ProjectsListTabs />
  </Suspense>
);

const ProjectsListTabs = () => {
  const t = useTranslations('projects');
  const [tab, setTab] = useQueryState(
    'tab',
    parseAsStringLiteral(BUILT_PROJECT_TABS).withDefault('all'),
  );

  const showNotBuiltYet = () => {
    toast.info(t('notBuiltYet'));
  };

  const statuses = [
    { id: ALL_STATUSES, label: t('list.allStatusesOption') },
    { id: 'notStarted', label: t('list.notStartedStatus') },
    { id: 'inProgress', label: t('list.inProgressStatus') },
    { id: 'complete', label: t('list.completeStatus') },
    { id: 'dropped', label: t('list.droppedStatus') },
  ];

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        const nextTab = BUILT_PROJECT_TABS.find(
          (builtTab) => builtTab === String(value),
        );

        if (!nextTab) {
          showNotBuiltYet();
          return;
        }

        setTab(nextTab === 'all' ? null : nextTab);
      }}
      className="gap-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:border-b">
        <div className="border-b sm:border-b-0">
          <TabsList variant="line" className="max-w-full overflow-x-auto">
            {PROJECT_TABS.map((projectTab) => (
              <TabsTrigger key={projectTab} value={projectTab}>
                {t(`list.${TAB_LABEL_KEYS[projectTab]}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <ProjectStatusFilter
          statuses={statuses}
          value={ALL_STATUSES}
          onChange={showNotBuiltYet}
        />
      </div>
      <TabsContent value="all">
        <APIErrorBoundary
          fallbacks={{
            default: () => (
              <p className="py-8 text-center text-muted-foreground">
                {t('list.loadError')}
              </p>
            ),
          }}
        >
          <Suspense fallback={<ProjectCardsSkeleton />}>
            <AllProjectsSuspense />
          </Suspense>
        </APIErrorBoundary>
      </TabsContent>
    </Tabs>
  );
};

const AllProjectsSuspense = () => {
  const t = useTranslations('projects.list');
  const [{ pages }, { fetchNextPage, hasNextPage, isFetchingNextPage }] =
    trpc.projects.list.useSuspenseInfiniteQuery(
      { limit: PAGE_LIMIT.md },
      { getNextPageParam: nextCursor },
    );

  const { ref, shouldShowTrigger } = useInfiniteScroll(fetchNextPage, {
    hasNextPage,
    isFetchingNextPage,
  });

  const projects = pages.flatMap((page) => page.items);

  if (projects.length === 0) {
    return <ProjectsEmptyState />;
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {projects.map((project) => (
          <ProjectListItem key={project.id} project={project} />
        ))}
      </ul>
      <p aria-live="polite" className="sr-only">
        {isFetchingNextPage ? t('loadingMore') : null}
      </p>
      {shouldShowTrigger ? (
        <div ref={ref}>
          {isFetchingNextPage ? <ProjectCardSkeleton /> : null}
        </div>
      ) : null}
    </div>
  );
};

const ProjectCardSkeleton = () => (
  <div className="flex flex-col gap-4 rounded-lg border p-4 sm:flex-row sm:items-center">
    <Skeleton className="aspect-video w-full rounded-md sm:aspect-auto sm:h-20 sm:w-28" />
    <div className="flex flex-1 flex-col gap-2">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-4 w-64" />
    </div>
    <div className="flex flex-col gap-2 sm:items-end">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-4 w-32" />
    </div>
  </div>
);

const ProjectCardsSkeleton = () => (
  <div className="flex flex-col gap-3">
    {Array.from({ length: 3 }).map((_, index) => (
      <ProjectCardSkeleton key={index} />
    ))}
  </div>
);

// Mirrors the toolbar of `ProjectsListTabs` so the cards do not move when the
// tabs replace it.
const ProjectsListSkeleton = () => (
  <div className="flex flex-col gap-4">
    <div className="flex h-12 items-center gap-1 border-b">
      <Skeleton className="mx-3 h-4 w-24" />
      <Skeleton className="mx-3 h-4 w-20" />
      <Skeleton className="mx-3 h-4 w-20" />
    </div>
    <ProjectCardsSkeleton />
  </div>
);
