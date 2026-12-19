'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useMaybeUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import {
  PROJECT_STATUSES,
  type ProjectStatus,
  isProjectStatus,
  nextCursor,
} from '@op/common/client';
import { useInfiniteScroll } from '@op/hooks';
import { Button } from '@op/sense/Button';
import { Skeleton } from '@op/sense/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import { useQueryStates } from 'nuqs';
import { type ReactNode, Suspense } from 'react';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import {
  getDefaultStewardOrganization,
  getStewardOrganizations,
} from '../CreateProjectWizard/getStewardOrganizations';
import { type NotBuiltYetAction, useNotBuiltYet } from '../notBuiltYet';
import { PROJECT_STATUS_LABEL_KEYS } from '../projectStatus';
import { useOpenCreateProject } from '../useOpenCreateProject';
import { ProjectListItem } from './ProjectListItem';
import { ProjectStatusFilter } from './ProjectStatusFilter';
import { ProjectsEmptyState } from './ProjectsEmptyState';
import { ProjectsNoMatchEmptyState } from './ProjectsNoMatchEmptyState';
import { YourProjectsEmptyState } from './YourProjectsEmptyState';
import { YourProjectsStewardEmptyState } from './YourProjectsStewardEmptyState';
import {
  ARCHIVED_PROJECTS_PROBE_INPUT,
  BUILT_PROJECT_TABS,
  DEFAULT_PROJECT_TAB,
  getProjectsListInput,
  projectsSearchParams,
} from './listInput';

const PROJECT_TABS = ['yours', 'following', 'all'] as const;

type ProjectTab = (typeof PROJECT_TABS)[number];

const NOT_BUILT_TAB_ACTIONS: Record<
  Exclude<ProjectTab, (typeof BUILT_PROJECT_TABS)[number]>,
  NotBuiltYetAction
> = {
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
  const tProjects = useTranslations('projects');
  const utils = trpc.useUtils();
  const showNotBuiltYet = useNotBuiltYet();
  const openCreateProject = useOpenCreateProject();
  const user = useMaybeUser();
  const defaultSteward = user
    ? getDefaultStewardOrganization({
        stewards: getStewardOrganizations(user),
        currentProfileId: user.currentProfileId,
      })
    : undefined;
  const [{ tab, status }, setSearchParams] =
    useQueryStates(projectsSearchParams);
  const getStatusLabel = (value: ProjectStatus) =>
    tProjects(PROJECT_STATUS_LABEL_KEYS[value]);

  const [archivedProbe] = trpc.projects.list.useSuspenseQuery(
    ARCHIVED_PROJECTS_PROBE_INPUT,
  );
  // Archived joins the filter only when a project is archived, or when the
  // filter already names it.
  const isArchivedOffered =
    archivedProbe.items.length > 0 || status === 'archived';

  const statuses = [
    { id: ALL_STATUSES, label: t('allStatusesOption') },
    ...PROJECT_STATUSES.filter(
      (projectStatus) => projectStatus !== 'archived' || isArchivedOffered,
    ).map((projectStatus) => ({
      id: projectStatus,
      label: getStatusLabel(projectStatus),
    })),
  ];

  const selectStatus = (statusId: string) => {
    void setSearchParams({
      status: isProjectStatus(statusId) ? statusId : null,
    });
  };

  const selectTab = (selectedTab: string) => {
    const builtTab = BUILT_PROJECT_TABS.find(
      (projectTab) => projectTab === selectedTab,
    );

    if (builtTab) {
      void setSearchParams({
        tab: builtTab === DEFAULT_PROJECT_TAB ? null : builtTab,
      });
      return;
    }

    if (isNotBuiltTab(selectedTab)) {
      showNotBuiltYet(NOT_BUILT_TAB_ACTIONS[selectedTab]);
    }
  };

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => selectTab(String(value))}
      className="gap-4"
    >
      <ProjectsToolbar
        tabs={
          <TabsList className="w-full overflow-x-auto sm:w-fit">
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
            value={status ?? ALL_STATUSES}
            onChange={selectStatus}
          />
        }
      />
      {BUILT_PROJECT_TABS.map((builtTab) => (
        <TabsContent key={builtTab} value={builtTab}>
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
              <ProjectsTabSuspense
                input={getProjectsListInput({ tab: builtTab, status })}
                emptyState={
                  <ProjectsTabEmptyState
                    tab={builtTab}
                    statusLabel={status ? getStatusLabel(status) : undefined}
                    onClearStatus={() => selectStatus(ALL_STATUSES)}
                    organizationName={defaultSteward?.name}
                    onCreateProject={openCreateProject}
                    onSeeFollowing={() => selectTab('following')}
                  />
                }
              />
            </Suspense>
          </APIErrorBoundary>
        </TabsContent>
      ))}
    </Tabs>
  );
};

const ProjectsTabSuspense = ({
  input,
  emptyState,
}: {
  input: ReturnType<typeof getProjectsListInput>;
  emptyState: ReactNode;
}) => {
  const t = useTranslations('projects.list');
  const tCommon = useTranslations();
  const [
    { pages },
    { fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError },
  ] = trpc.projects.list.useSuspenseInfiniteQuery(input, {
    getNextPageParam: nextCursor,
  });

  const { ref, shouldShowTrigger } = useInfiniteScroll(fetchNextPage, {
    hasNextPage,
    isFetchingNextPage,
    enabled: !isFetchNextPageError,
  });

  const projects = pages.flatMap((page) => page.items);

  if (projects.length === 0) {
    return emptyState;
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

const ProjectsTabEmptyState = ({
  tab,
  statusLabel,
  onClearStatus,
  organizationName,
  onCreateProject,
  onSeeFollowing,
}: {
  tab: (typeof BUILT_PROJECT_TABS)[number];
  /** The label of the status filter. Omit when no filter is set. */
  statusLabel?: string;
  onClearStatus: () => void;
  organizationName?: string;
  onCreateProject: () => void;
  onSeeFollowing: () => void;
}) => {
  const t = useTranslations('projects.list');

  if (statusLabel !== undefined) {
    return (
      <ProjectsNoMatchEmptyState
        statusLabel={statusLabel}
        onClearFilter={onClearStatus}
      />
    );
  }

  if (tab === 'yours') {
    return (
      <YourProjectsTabEmptyState
        organizationName={organizationName}
        onCreateProject={onCreateProject}
        onSeeFollowing={onSeeFollowing}
      />
    );
  }

  return (
    <ProjectsEmptyState
      action={
        <Button variant="outline" onClick={onCreateProject}>
          <LuPlus data-icon="inline-start" />
          {t('createProjectAction')}
        </Button>
      }
    />
  );
};

// A person who may create a project sees the create variant; any other person
// is pointed at the projects they follow.
const YourProjectsTabEmptyState = ({
  organizationName,
  onCreateProject,
  onSeeFollowing,
}: {
  organizationName?: string;
  onCreateProject: () => void;
  onSeeFollowing: () => void;
}) =>
  organizationName === undefined ? (
    <YourProjectsEmptyState onSeeFollowing={onSeeFollowing} />
  ) : (
    <YourProjectsStewardEmptyState
      organizationName={organizationName}
      onCreateProject={onCreateProject}
    />
  );

const ProjectsToolbar = ({
  tabs,
  filter,
}: {
  tabs: ReactNode;
  filter: ReactNode;
}) => (
  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
    {tabs}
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
    <div className="flex flex-1 flex-col justify-start gap-2 px-4 pt-4 pb-0 sm:px-0 sm:py-6">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-5 w-64" />
    </div>
    <div className="flex flex-col gap-2 px-4 pt-2 pb-4 sm:items-end sm:py-6 sm:ps-0 sm:pe-6">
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
      tabs={<Skeleton className="h-11 w-full rounded-lg sm:w-80" />}
      filter={<Skeleton className="h-11 w-32 rounded-lg" />}
    />
    <ProjectCardsSkeleton />
  </div>
);
