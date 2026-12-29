'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import type { ListedProject } from '@op/api/encoders';
import type { ProjectStatusKind } from '@op/common/client';
import { Card, CardContent } from '@op/sense/Card';
import { Header2 } from '@op/sense/Header';
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense } from 'react';
import { LuClock, LuTriangleAlert } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { ProjectStatusLabel } from '../ProjectsList/ProjectStatusLabel';
import { PROJECTS_FEATURE_FLAG } from '../featureFlag';
import { getProjectPath } from '../paths';
import { useProjectDates } from '../projectDates';
import { useProjectStatusLabel } from '../projectStatus';
import { ORGANIZATION_PROJECTS_TAB } from './OrganizationProjectsTab';
import { getOrganizationProjectsSummaryInput } from './organizationProjectsInput';

/** A project in one of these kinds no longer posts updates, so its row tells when it got there. */
const FINISHED_STATUS_KINDS = new Set<ProjectStatusKind>([
  'complete',
  'dropped',
  'archived',
]);

/**
 * The last updated projects an organization stewards, on the Home tab of its
 * profile. Renders nothing while the projects flag is off.
 */
export const OrganizationProjectsCard = ({
  profileId,
  slug,
}: {
  /** The organization's profile. */
  profileId: string;
  slug: string;
}) => {
  const t = useTranslations('projects.organization');
  const isEnabled = useFeatureFlag(PROJECTS_FEATURE_FLAG);

  if (!isEnabled) {
    return null;
  }

  return (
    <section className="flex flex-col gap-4">
      <Header2 className="text-title">{t('cardTitle')}</Header2>
      <APIErrorBoundary fallbacks={{ default: () => <CardLoadError /> }}>
        <Suspense fallback={<Skeleton className="h-40 w-full rounded-lg" />}>
          <OrganizationProjectsCardSuspense profileId={profileId} slug={slug} />
        </Suspense>
      </APIErrorBoundary>
    </section>
  );
};

const OrganizationProjectsCardSuspense = ({
  profileId,
  slug,
}: {
  profileId: string;
  slug: string;
}) => {
  const t = useTranslations('projects.organization');
  const [{ items: projects }] = trpc.projects.list.useSuspenseQuery(
    getOrganizationProjectsSummaryInput(profileId),
  );

  if (projects.length === 0) {
    return (
      <Card className="py-4">
        <CardContent className="px-6">
          <p className="text-muted-foreground">{t('cardEmpty')}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card className="py-0">
        <CardContent className="px-6">
          <ul role="list" className="flex flex-col divide-y">
            {projects.map((project) => (
              <OrganizationProjectRow key={project.id} project={project} />
            ))}
          </ul>
        </CardContent>
      </Card>
      <Link
        href={`/org/${slug}?tab=${ORGANIZATION_PROJECTS_TAB}`}
        className="text-primary"
      >
        {t('seeAllAction')}
      </Link>
    </>
  );
};

const OrganizationProjectRow = ({ project }: { project: ListedProject }) => (
  <li className="flex flex-col gap-1 py-4">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Link
        href={getProjectPath(project.slug)}
        className="font-strong text-foreground"
      >
        <bdi>{project.name}</bdi>
      </Link>
      <ProjectStatusLabel status={project.status} onHold={project.onHold} />
    </div>
    <p className="flex items-start gap-2 text-muted-foreground">
      {project.isUpdateOverdue ? (
        <LuTriangleAlert className="mt-1 size-4 shrink-0" aria-hidden />
      ) : (
        <LuClock className="mt-1 size-4 shrink-0" aria-hidden />
      )}
      <ProjectRowMeta project={project} />
    </p>
  </li>
);

const ProjectRowMeta = ({ project }: { project: ListedProject }) => {
  const t = useTranslations('projects');
  const { formatDate, formatDay } = useProjectDates();
  const getStatusLabel = useProjectStatusLabel();

  if (FINISHED_STATUS_KINDS.has(project.status.kind)) {
    const status = getStatusLabel(project.status);

    return (
      <span>
        {project.statusUpdatedAt
          ? t('organization.statusOnDate', {
              status,
              date: formatDate(project.statusUpdatedAt),
            })
          : status}
      </span>
    );
  }

  const lastUpdated = project.lastUpdatedAt
    ? t('list.lastUpdated', { date: formatDate(project.lastUpdatedAt) })
    : t('list.noUpdatesYet');

  if (!project.nextUpdateDueOn) {
    return <span>{lastUpdated}</span>;
  }

  return (
    <span>
      {lastUpdated}
      {' · '}
      {project.isUpdateOverdue
        ? t('cadence.updateOverdueShort')
        : t('cadence.nextUpdateDue', {
            date: formatDay(project.nextUpdateDueOn),
          })}
    </span>
  );
};

const CardLoadError = () => {
  const t = useTranslations('projects.list');

  return (
    <Card className="py-4">
      <CardContent className="px-6">
        <p role="alert" className="text-muted-foreground">
          {t('loadError')}
        </p>
      </CardContent>
    </Card>
  );
};
