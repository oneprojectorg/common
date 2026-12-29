'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useTrackPageView } from '@/hooks/useTrackPageView';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useMaybeUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import {
  type ListProjectsInput,
  PAGE_LIMIT,
  PROJECT_STATUS_KINDS,
  type ProjectStatusKind,
  isProjectStatusKind,
  nextCursor,
} from '@op/common/client';
import { Button } from '@op/sense/Button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { Header2 } from '@op/sense/Header';
import { Skeleton } from '@op/sense/Skeleton';
import { TabsContent, TabsTrigger } from '@op/sense/Tabs';
import { cn } from '@op/sense/lib/utils';
import { Suspense, useState } from 'react';
import { LuFolder, LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { getStewardOrganizations } from '../CreateProjectWizard/getStewardOrganizations';
import {
  ProjectCardsSkeleton,
  ProjectsLoadError,
  ProjectsTabSuspense,
} from '../ProjectsList';
import { ProjectStatusFilter } from '../ProjectsList/ProjectStatusFilter';
import { ProjectsEmptyState } from '../ProjectsList/ProjectsEmptyState';
import { PROJECTS_FEATURE_FLAG } from '../featureFlag';
import { PROJECT_STATUS_LABEL_KEYS } from '../projectStatus';
import { useOpenCreateProject } from '../useOpenCreateProject';
import { getOrganizationProjectsSummaryInput } from './organizationProjectsInput';

interface OrganizationProjectsProps {
  /** The organization's profile. */
  profileId: string;
  organizationName: string;
}

/** The value of the Projects tab on an organization's profile. */
export const ORGANIZATION_PROJECTS_TAB = 'projects';

const ALL_STATUSES = 'all';

/** The Projects tab of an organization. Renders nothing while the projects flag is off. */
export const OrganizationProjectsTabTrigger = () => {
  const t = useTranslations('projects.organization');
  const isEnabled = useFeatureFlag(PROJECTS_FEATURE_FLAG);

  if (!isEnabled) {
    return null;
  }

  return (
    <TabsTrigger value={ORGANIZATION_PROJECTS_TAB}>{t('tabLabel')}</TabsTrigger>
  );
};

/** The panel of the Projects tab. Renders nothing while the projects flag is off. */
export const OrganizationProjectsTabPanel = ({
  className,
  ...props
}: OrganizationProjectsProps & { className?: string }) => {
  const isEnabled = useFeatureFlag(PROJECTS_FEATURE_FLAG);

  if (!isEnabled) {
    return null;
  }

  return (
    <TabsContent
      value={ORGANIZATION_PROJECTS_TAB}
      className={cn('grow px-4 pt-2 pb-6 sm:px-0 sm:pt-0', className)}
    >
      <OrganizationProjectsPanel {...props} />
    </TabsContent>
  );
};

const OrganizationProjectsPanel = (props: OrganizationProjectsProps) => {
  const utils = trpc.useUtils();
  useTrackPageView(
    'organization_projects_viewed',
    { organization_profile_id: props.profileId },
    [props.profileId],
  );

  return (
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
      <Suspense fallback={<OrganizationProjectsSkeleton />}>
        <OrganizationProjectsSuspense {...props} />
      </Suspense>
    </APIErrorBoundary>
  );
};

const OrganizationProjectsSuspense = ({
  profileId,
  organizationName,
}: OrganizationProjectsProps) => {
  const t = useTranslations('projects.list');
  const tOrganization = useTranslations('projects.organization');
  const tProjects = useTranslations('projects');
  const getStatusKindLabel = (kind: ProjectStatusKind) =>
    tProjects(PROJECT_STATUS_LABEL_KEYS[kind]);
  const [status, setStatus] = useState<ProjectStatusKind | null>(null);
  const user = useMaybeUser();
  const openCreateProject = useOpenCreateProject({
    stewardProfileId: profileId,
  });
  const canCreateProject = user
    ? getStewardOrganizations(user).some(
        (organization) => organization.id === profileId,
      )
    : false;

  // Tells whether the organization has any project to filter.
  const [summary] = trpc.projects.list.useSuspenseQuery(
    getOrganizationProjectsSummaryInput(profileId),
  );

  if (summary.total === 0) {
    return (
      <ProjectsEmptyState
        description={
          canCreateProject
            ? tOrganization('stewardEmptyDescription')
            : tOrganization.rich('visitorEmptyDescription', {
                organization: organizationName,
                bdi: (chunks) => <bdi>{chunks}</bdi>,
              })
        }
        action={
          canCreateProject ? (
            <Button variant="outline" onClick={openCreateProject}>
              <LuPlus data-icon="inline-start" />
              {t('createProjectAction')}
            </Button>
          ) : undefined
        }
      />
    );
  }

  const listInput = {
    limit: PAGE_LIMIT.md,
    stewardProfileId: profileId,
    orderBy: 'lastUpdated' as const,
    statusKinds: status ? [status] : undefined,
  };
  const statuses = [
    { id: ALL_STATUSES, label: t('allStatusesOption') },
    ...PROJECT_STATUS_KINDS.filter(
      (projectStatus) => projectStatus !== 'archived',
    ).map((projectStatus) => ({
      id: projectStatus,
      label: getStatusKindLabel(projectStatus),
    })),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div aria-live="polite">
          <Suspense fallback={<Skeleton className="h-7 w-28" />}>
            <FilteredProjectCount input={listInput} />
          </Suspense>
        </div>
        <ProjectStatusFilter
          statuses={statuses}
          value={status ?? ALL_STATUSES}
          onChange={(statusId) =>
            setStatus(isProjectStatusKind(statusId) ? statusId : null)
          }
        />
      </div>
      <Suspense fallback={<ProjectCardsSkeleton />}>
        <ProjectsTabSuspense
          input={listInput}
          emptyState={status ? <OrganizationProjectsNoMatchEmptyState /> : null}
        />
      </Suspense>
    </div>
  );
};

/** The status filter hides every project of the organization. */
const OrganizationProjectsNoMatchEmptyState = () => {
  const tList = useTranslations('projects.list');
  const tOrganization = useTranslations('projects.organization');

  return (
    <Empty className="pt-8">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuFolder aria-hidden />
        </EmptyMedia>
        <EmptyTitle render={<h2 />}>{tList('noMatchTitle')}</EmptyTitle>
        <EmptyDescription>
          {tOrganization('noMatchDescription')}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
};

/** The number of projects that match the status filter, from the list's own read. */
const FilteredProjectCount = ({
  input,
}: {
  input: Omit<ListProjectsInput, 'cursor'>;
}) => {
  const tOrganization = useTranslations('projects.organization');
  const [{ pages }] = trpc.projects.list.useSuspenseInfiniteQuery(input, {
    getNextPageParam: nextCursor,
  });

  return (
    <Header2 className="text-title font-normal">
      {tOrganization('projectCount', { count: pages[0]?.total ?? 0 })}
    </Header2>
  );
};

const OrganizationProjectsSkeleton = () => (
  <div className="flex flex-col gap-4">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <Skeleton className="h-7 w-28" />
      <Skeleton className="h-11 w-32 rounded-lg" />
    </div>
    <ProjectCardsSkeleton />
  </div>
);
