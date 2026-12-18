'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { nextCursor } from '@op/common/client';
import { useInfiniteScroll } from '@op/hooks';
import { Button } from '@op/sense/Button';
import { Skeleton } from '@op/sense/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { type ReactNode, Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { type NotBuiltYetAction, useNotBuiltYet } from '../notBuiltYet';
import { ProjectListItem } from './ProjectListItem';
import { PROJECT_STATUSES, PROJECT_STATUS_LABEL_KEYS } from './ProjectStatus';
import { ProjectStatusFilter } from './ProjectStatusFilter';
import { ProjectsEmptyState } from './ProjectsEmptyState';
import { projectsListInput } from './listInput';

const PROJECT_TABS = ['yours', 'following', 'all'] as const;

type ProjectTab = (typeof PROJECT_TABS)[number];

/** Tabs with a backend. To enable a tab, move it here from the map below and give it its query. */
const BUILT_PROJECT_TABS = ['all'] as const satisfies readonly ProjectTab[];

const NOT_BUILT_TAB_ACTIONS: Record<
  Exclude<ProjectTab, (typeof BUILT_PROJECT_TABS)[number]>,
  NotBuiltYetAction
> = {
  yours: 'list_tab_yours',
  following: 'list_tab_following',
};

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
  const t = useTranslations('projects.list');
  const utils = trpc.useUtils();
  const showNotBuiltYet = useNotBuiltYet();
  const [tab, setTab] = useQueryState(
    'tab',
    parseAsStringLiteral(BUILT_PROJECT_TABS).withDefault('all'),
  );

  const statuses = [
    { id: ALL_STATUSES, label: t('allStatusesOption') },
    ...PROJECT_STATUSES.map((status) => ({
      id: status,
      label: t(PROJECT_STATUS_LABEL_KEYS[status]),
    })),
  ];

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        const selectedTab = String(value);
        const builtTab = BUILT_PROJECT_TABS.find(
          (projectTab) => projectTab === selectedTab,
        );

        if (builtTab) {
          setTab(builtTab === 'all' ? null : builtTab);
          return;
        }

        if (isNotBuiltTab(selectedTab)) {
          showNotBuiltYet(NOT_BUILT_TAB_ACTIONS[selectedTab]);
        }
      }}
      className="gap-4"
    >
      <ProjectsToolbar
        tabs={
          <TabsList variant="line" className="max-w-full overflow-x-auto">
            {PROJECT_TABS.map((projectTab) => (
              <TabsTrigger key={projectTab} value={projectTab}>
                {t(TAB_LABEL_KEYS[projectTab])}
              </TabsTrigger>
            ))}
          </TabsList>
        }
        filter={
          <ProjectStatusFilter
            statuses={statuses}
            value={ALL_STATUSES}
            onChange={() => showNotBuiltYet('list_status_filter')}
          />
        }
      />
      <TabsContent value="all">
        <APIErrorBoundary
          fallbacks={{
            default: ({ resetErrorBoundary }) => (
              <ProjectsLoadError
                onRetry={() => {
                  void utils.projects.list.reset();
                  resetErrorBoundary();
                }}
              />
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
  const tCommon = useTranslations();
  const [
    { pages },
    { fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError },
  ] = trpc.projects.list.useSuspenseInfiniteQuery(projectsListInput, {
    getNextPageParam: nextCursor,
  });

  const { ref, shouldShowTrigger } = useInfiniteScroll(fetchNextPage, {
    hasNextPage,
    isFetchingNextPage,
    enabled: !isFetchNextPageError,
  });

  const projects = pages.flatMap((page) => page.items);

  if (projects.length === 0) {
    return <ProjectsEmptyState />;
  }

  return (
    <div className="flex flex-col gap-4">
      <ul role="list" className="flex flex-col gap-4">
        {projects.map((project) => (
          <ProjectListItem key={project.id} project={project} />
        ))}
      </ul>
      <div aria-live="polite">
        {isFetchNextPageError ? (
          <div className="flex items-center justify-center gap-3 py-4">
            <p className="text-sm text-muted-foreground">
              {t('loadMoreError')}
            </p>
            <Button variant="outline" size="sm" onClick={() => fetchNextPage()}>
              {tCommon('Try again')}
            </Button>
          </div>
        ) : (
          <p className="sr-only">
            {getLoadMoreStatus({
              isFetchingNextPage,
              pageCount: pages.length,
              loadingText: t('loadingMore'),
              loadedText: t('loadedCount', { count: projects.length }),
            })}
          </p>
        )}
      </div>
      {shouldShowTrigger ? (
        <div ref={ref}>
          {isFetchingNextPage ? <ProjectCardSkeleton /> : null}
        </div>
      ) : null}
    </div>
  );
};

const ProjectsToolbar = ({
  tabs,
  filter,
}: {
  tabs: ReactNode;
  filter: ReactNode;
}) => (
  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:border-b">
    <div className="border-b sm:border-b-0">{tabs}</div>
    {filter}
  </div>
);

const isNotBuiltTab = (
  tab: string,
): tab is keyof typeof NOT_BUILT_TAB_ACTIONS => tab in NOT_BUILT_TAB_ACTIONS;

const ProjectsLoadError = ({ onRetry }: { onRetry: () => void }) => {
  const t = useTranslations('projects.list');
  const tCommon = useTranslations();

  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-3 py-8 text-center"
    >
      <p className="text-muted-foreground">{t('loadError')}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {tCommon('Try again')}
      </Button>
    </div>
  );
};

const getLoadMoreStatus = ({
  isFetchingNextPage,
  pageCount,
  loadingText,
  loadedText,
}: {
  isFetchingNextPage: boolean;
  pageCount: number;
  loadingText: string;
  loadedText: string;
}) => {
  if (isFetchingNextPage) {
    return loadingText;
  }

  return pageCount > 1 ? loadedText : null;
};

const ProjectCardSkeleton = () => (
  <div className="flex flex-col overflow-hidden rounded-lg border sm:min-h-34.5 sm:flex-row sm:gap-6">
    <Skeleton className="min-h-30 rounded-none sm:w-51.5" />
    <div className="flex flex-1 flex-col justify-center gap-2 p-4 sm:px-0 sm:py-6">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-5 w-64" />
    </div>
    <div className="flex flex-col justify-center gap-2 px-4 pb-4 sm:items-end sm:py-6 sm:ps-0 sm:pe-6">
      <Skeleton className="h-5 w-24" />
      <Skeleton className="h-5 w-32" />
    </div>
  </div>
);

const ProjectCardsSkeleton = () => (
  <div className="flex flex-col gap-4">
    {Array.from({ length: 3 }).map((_, index) => (
      <ProjectCardSkeleton key={index} />
    ))}
  </div>
);

// Mirrors the toolbar of `ProjectsListTabs` so the cards do not move when the
// tabs replace it.
const ProjectsListSkeleton = () => (
  <div className="flex flex-col gap-4">
    <ProjectsToolbar
      tabs={
        <div className="flex h-12 items-center gap-1">
          <Skeleton className="mx-3 h-4 w-24" />
          <Skeleton className="mx-3 h-4 w-20" />
          <Skeleton className="mx-3 h-4 w-20" />
        </div>
      }
      filter={<Skeleton className="h-8 w-32 rounded-md" />}
    />
    <ProjectCardsSkeleton />
  </div>
);
