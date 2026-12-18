'use client';

import { getPublicUrl } from '@/utils';
import { ResourceErrorBoundary } from '@/utils/ResourceErrorBoundary';
import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';
import { Header2 } from '@op/sense/Header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { Suspense, useId } from 'react';
import { LuFolder, LuMapPin } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useProjectDates } from '../projectDates';
import { ProjectAboutCard } from './ProjectAboutCard';
import { ProjectColumn } from './ProjectColumn';
import { ProjectFollowButton } from './ProjectFollowButton';
import {
  ProjectFollowerCount,
  ProjectFollowerCountBadge,
} from './ProjectFollowerCount';
import { ProjectFollowersList } from './ProjectFollowersList';
import { ProjectHero } from './ProjectHero';
import { ProjectHistoryCard } from './ProjectHistoryCard';
import { ProjectLocationCard } from './ProjectLocationCard';
import { ProjectMoreMenu } from './ProjectMoreMenu';
import { ProjectPageSkeleton } from './ProjectPageSkeleton';
import { ProjectStatusCard } from './ProjectStatusCard';
import { ProjectStewardsCard } from './ProjectStewardsCard';
import { ProjectStewardsLine } from './ProjectStewardsLine';
import { ProjectUpdates } from './ProjectUpdates';
import { ProjectVisibilityTag } from './ProjectVisibilityTag';
import {
  PROJECT_TABS,
  type ProjectTab,
  getProjectHistoryEntries,
  isProjectTab,
} from './projectPageSections';

/** The project page. An unknown slug or no access renders the house 404 or 403. */
export const ProjectPage = ({ slug }: { slug: string }) => (
  <ResourceErrorBoundary>
    <Suspense fallback={<ProjectPageSkeleton />}>
      <ProjectPageSuspense slug={slug} />
    </Suspense>
  </ResourceErrorBoundary>
);

// No steward organization exists in the database yet.
const NO_STEWARDS: Array<{ id: string; name: string }> = [];

const ProjectPageSuspense = ({ slug }: { slug: string }) => {
  const t = useTranslations('projects.page');
  const [project] = trpc.projects.get.useSuspenseQuery({ slug });
  const [tab, setTab] = useQueryState(
    'tab',
    parseAsStringLiteral(PROJECT_TABS).withDefault('overview'),
  );

  const canUpdate = project.access.update;
  const address = project.location?.address;
  const coverUrl = getPublicUrl(project.headerImage?.name);
  const hasCover = Boolean(coverUrl);

  const meta = [
    {
      key: 'stewards',
      node: <ProjectStewardsLine stewards={NO_STEWARDS} />,
      isShown: NO_STEWARDS.length > 0,
    },
    {
      key: 'followers',
      node: (
        <ProjectFollowerCount
          profileId={project.profileId}
          hasCover={hasCover}
          onSelect={() => setTab('followers')}
        />
      ),
      isShown: true,
    },
    {
      key: 'visibility',
      node: <ProjectVisibilityTag visibility="public" />,
      isShown: canUpdate,
    },
    {
      key: 'place',
      node: (
        <span className="flex items-center gap-1.5">
          <LuMapPin aria-hidden className="size-4" />
          <bdi>{address}</bdi>
        </span>
      ),
      isShown: Boolean(address),
    },
  ].filter((item) => item.isShown);

  const handleTabChange = (value: unknown) => {
    if (isProjectTab(value)) {
      setTab(value);
    }
  };

  return (
    <div data-layout="full-bleed" className="flex w-full flex-col">
      <ProjectHero
        project={project}
        coverUrl={coverUrl}
        meta={meta}
        actions={
          <>
            {canUpdate ? null : (
              <ProjectFollowButton project={project} hasCover={hasCover} />
            )}
            <ProjectMoreMenu project={project} />
          </>
        }
      />
      <Tabs value={tab} onValueChange={handleTabChange} className="gap-0">
        <ProjectColumn className="mt-8">
          <div className="border-b">
            <TabsList variant="line">
              <TabsTrigger value={'overview' satisfies ProjectTab}>
                {t('overviewTab')}
              </TabsTrigger>
              <TabsTrigger value={'followers' satisfies ProjectTab}>
                {t('followersTab')}
                <ProjectFollowerCountBadge profileId={project.profileId} />
              </TabsTrigger>
            </TabsList>
          </div>
        </ProjectColumn>
        <ProjectColumn className="pt-8 pb-16">
          <TabsContent value={'overview' satisfies ProjectTab}>
            <ProjectOverview project={project} />
          </TabsContent>
          <TabsContent value={'followers' satisfies ProjectTab}>
            <ProjectFollowersList profileId={project.profileId} />
          </TabsContent>
        </ProjectColumn>
      </Tabs>
    </div>
  );
};

const ProjectOverview = ({ project }: { project: ProjectWithAccess }) => {
  const t = useTranslations('projects.page');
  const { formatDate } = useProjectDates();
  const updatesHeadingId = useId();
  const canUpdate = project.access.update;
  const createdAt = project.createdAt ?? undefined;

  const historyRows = getProjectHistoryEntries(project).map((entry) => {
    const date = entry.createdAt ? formatDate(entry.createdAt) : undefined;
    let detail = date;
    if (entry.isFromScratch) {
      detail = date
        ? t('historyFromScratchDetail', { date })
        : t('historyNotFromProcess');
    }

    return {
      id: entry.id,
      title: t('historyCreatedTitle'),
      icon: <LuFolder aria-hidden className="size-4 shrink-0" />,
      detail,
    };
  });

  return (
    <div className="flex flex-col gap-10 lg:flex-row lg:items-start lg:gap-8 xl:gap-12">
      <section
        aria-labelledby={updatesHeadingId}
        className="flex min-w-0 flex-1 flex-col gap-4"
      >
        <Header2 id={updatesHeadingId} className="text-title font-normal">
          {t('updatesHeading')}
        </Header2>
        <ProjectUpdates profileId={project.profileId} canPost={canUpdate} />
      </section>

      <aside className="flex flex-col gap-10 lg:w-80 lg:shrink-0 xl:w-104">
        <ProjectStatusCard
          status="notStarted"
          phases={[
            { id: 'notStarted', state: 'current', reachedAt: createdAt },
            { id: 'inProgress', state: 'ahead' },
            { id: 'complete', state: 'ahead' },
          ]}
          nextUpdate={canUpdate ? t('noSetCadence') : undefined}
          canSetCadence={canUpdate}
        />
        <ProjectLocationCard location={project.location} canEdit={canUpdate} />
        <ProjectAboutCard
          description={project.description}
          website={project.website}
          canEdit={canUpdate}
        />
        <ProjectStewardsCard stewards={[]} pending={[]} canEdit={canUpdate} />
        <ProjectHistoryCard rows={historyRows} />
      </aside>
    </div>
  );
};
