'use client';

import { ResourceErrorBoundary } from '@/utils/ResourceErrorBoundary';
import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';
import { APP_NAME } from '@op/core';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { Suspense, useEffect, useId, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { PROJECT_UPDATES_SECTION_ID } from '../paths';
import { ProjectAboutSection } from './ProjectAboutSection';
import { ProjectArchivedBanner } from './ProjectArchivedBanner';
import { ProjectColumn } from './ProjectColumn';
import { ProjectFollowerCountBadge } from './ProjectFollowerCount';
import { ProjectFollowersList } from './ProjectFollowersList';
import { ProjectHeroSection } from './ProjectHeroSection';
import { type ProjectOrigin, ProjectHistoryCard } from './ProjectHistoryCard';
import { ProjectLocationSection } from './ProjectLocationSection';
import { ProjectPageSkeleton } from './ProjectPageSkeleton';
import { ProjectStatusCard } from './ProjectStatusCard';
import { ProjectStewardsSection } from './ProjectStewardsSection';
import { ProjectStewardshipAsks } from './ProjectStewardshipAsks';
import { ProjectUpdates } from './ProjectUpdates';
import { ProjectUpdatesHeading } from './ProjectUpdatesHeading';
import type { ProjectEditProps, ProjectEditSection } from './projectEdit';
import {
  PROJECT_TABS,
  type ProjectTab,
  getUpdateAuthors,
  isFromScratch,
  isProjectTab,
} from './projectPageSections';

/** The project page. An unknown slug or no access renders the house 404 or 403. */
export const ProjectPage = ({ slug }: { slug: string }) => {
  const utils = trpc.useUtils();
  // After a remove, the page unmounts the project query, so the delete's
  // refresh does not read the gone project and stale data with live Edit
  // controls does not stay on screen.
  const [isRemoved, setIsRemoved] = useState(false);

  // Clear the cached project once no observer is left, so no later read on
  // the client finds the removed project.
  useEffect(() => {
    if (isRemoved) {
      void utils.projects.get.reset({ slug });
    }
  }, [isRemoved, slug, utils]);

  if (isRemoved) {
    return <ProjectPageSkeleton />;
  }

  return (
    <ResourceErrorBoundary>
      <Suspense fallback={<ProjectPageSkeleton />}>
        <ProjectPageSuspense slug={slug} onRemoved={() => setIsRemoved(true)} />
      </Suspense>
    </ResourceErrorBoundary>
  );
};

const ProjectPageSuspense = ({
  slug,
  onRemoved,
}: {
  slug: string;
  onRemoved: () => void;
}) => {
  const t = useTranslations('projects.page');
  const [project] = trpc.projects.get.useSuspenseQuery({ slug });
  const [tab, setTab] = useQueryState(
    'tab',
    parseAsStringLiteral(PROJECT_TABS).withDefault('overview'),
  );
  // One section is in edit mode at a time. The others hide their Edit
  // action until it closes, so a draft is not lost by accident.
  const [editingSection, setEditingSection] =
    useState<ProjectEditSection | null>(null);

  const getEditProps = (section: ProjectEditSection): ProjectEditProps => ({
    isEditing: editingSection === section,
    canStartEditing: editingSection === null,
    onEditingChange: (isEditing: boolean) =>
      setEditingSection(isEditing ? section : null),
  });

  // The server sets the tab title once; a rename on the page changes it here.
  useEffect(() => {
    document.title = `${project.name} | ${APP_NAME}`;
  }, [project.name]);

  const handleTabChange = (value: unknown) => {
    if (isProjectTab(value)) {
      setTab(value);
    }
  };

  return (
    <div data-layout="full-bleed" className="flex w-full flex-col">
      {project.archive ? (
        <ProjectArchivedBanner project={project} archive={project.archive} />
      ) : null}
      <ProjectHeroSection
        project={project}
        {...getEditProps('hero')}
        onFollowersSelect={() => setTab('followers')}
        onRemoved={onRemoved}
      />
      {project.answerableStewardProfileIds.length > 0 ? (
        <ProjectColumn className="mt-8">
          <ProjectStewardshipAsks project={project} />
        </ProjectColumn>
      ) : null}
      <Tabs value={tab} onValueChange={handleTabChange} className="gap-0">
        <ProjectColumn className="mt-8">
          <div className="border-b">
            <TabsList variant="line">
              <TabsTrigger value={'overview' satisfies ProjectTab}>
                {t('overviewTab')}
              </TabsTrigger>
              <TabsTrigger value={'followers' satisfies ProjectTab}>
                {t('followersTab')}
                <ProjectFollowerCountBadge projectId={project.id} />
              </TabsTrigger>
            </TabsList>
          </div>
        </ProjectColumn>
        <ProjectColumn className="pt-8 pb-16">
          <TabsContent value={'overview' satisfies ProjectTab}>
            <ProjectOverview
              project={project}
              locationEditProps={getEditProps('location')}
              aboutEditProps={getEditProps('about')}
              stewardsEditProps={getEditProps('stewards')}
            />
          </TabsContent>
          <TabsContent value={'followers' satisfies ProjectTab}>
            <ProjectFollowersList projectId={project.id} />
          </TabsContent>
        </ProjectColumn>
      </Tabs>
    </div>
  );
};

const ProjectOverview = ({
  project,
  locationEditProps,
  aboutEditProps,
  stewardsEditProps,
}: {
  project: ProjectWithAccess;
  locationEditProps: ProjectEditProps;
  aboutEditProps: ProjectEditProps;
  stewardsEditProps: ProjectEditProps;
}) => {
  const t = useTranslations('projects.page');
  const updatesHeadingId = useId();
  const canUpdate = project.access.update;
  const createdAt = project.createdAt ?? undefined;
  const origin: ProjectOrigin | undefined =
    project.process && project.proposals.length > 0
      ? { process: project.process, proposals: project.proposals }
      : undefined;

  return (
    <div className="flex flex-col gap-10 lg:flex-row lg:items-start lg:gap-8 xl:gap-12">
      <section
        id={PROJECT_UPDATES_SECTION_ID}
        aria-labelledby={updatesHeadingId}
        className="flex min-w-0 flex-1 flex-col gap-2"
      >
        <ProjectUpdatesHeading
          id={updatesHeadingId}
          updateCount={project.updateCount}
        />
        <ProjectUpdates
          projectId={project.id}
          profileId={project.profileId}
          status={project.status}
          phase={project.phase}
          onHold={project.onHold}
          phases={project.phases}
          updateAuthors={getUpdateAuthors(project)}
          canModerate={project.access.admin}
          createdAt={createdAt}
          creators={project.creators}
          origin={origin}
        />
      </section>

      <aside className="flex flex-col gap-10 lg:w-80 lg:shrink-0 xl:w-104">
        <ProjectStatusCard
          phases={project.phases}
          status={project.status}
          phase={project.phase}
          phaseUpdatedAt={project.phaseUpdatedAt}
          phaseReachedDates={project.phaseReachedDates}
          onHold={project.onHold}
          statusUpdatedAt={project.statusUpdatedAt}
          archive={project.archive}
          statusReason={project.statusReason}
          createdAt={createdAt}
          nextUpdate={canUpdate ? t('noSetCadence') : undefined}
          canSetCadence={canUpdate}
        />
        <ProjectLocationSection project={project} {...locationEditProps} />
        <ProjectAboutSection project={project} {...aboutEditProps} />
        <ProjectStewardsSection project={project} {...stewardsEditProps} />
        <ProjectHistoryCard
          projectId={project.id}
          isFromScratch={isFromScratch(project)}
          origin={origin}
        />
      </aside>
    </div>
  );
};
