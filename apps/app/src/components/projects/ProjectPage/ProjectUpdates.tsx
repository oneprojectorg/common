import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import type { ProjectStatus } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { QueryErrorResetBoundary } from '@tanstack/react-query';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { PostFeedSkeleton } from '@/components/PostFeed';

import { ProjectUpdateComposer } from './updates/ProjectUpdateComposer';
import { ProjectUpdatesFeedSuspense } from './updates/ProjectUpdatesFeed';

/** The body of the Updates column: the composer and the timeline. */
export const ProjectUpdates = ({
  projectId,
  profileId,
  status,
  canPost,
  canModerate,
  createdAt,
}: {
  projectId: string;
  /** The project's profile, which the updates feed reads. */
  profileId: string;
  status: ProjectStatus;
  /** Whether the viewer can post an update. */
  canPost: boolean;
  /** Whether the viewer may delete any update or reply. */
  canModerate: boolean;
  /** When the project was created. Omit to show no created row. */
  createdAt?: string;
}) => (
  <div className="flex flex-col gap-6">
    {canPost ? (
      <ProjectUpdatesComposerSlot
        projectId={projectId}
        profileId={profileId}
        status={status}
      />
    ) : null}
    <QueryErrorResetBoundary>
      {({ reset }) => (
        <APIErrorBoundary
          fallbacks={{
            default: ({ resetErrorBoundary }) => (
              <ProjectUpdatesLoadError
                onRetry={() => {
                  reset();
                  resetErrorBoundary();
                }}
              />
            ),
          }}
        >
          <Suspense fallback={<PostFeedSkeleton numPosts={2} />}>
            <ProjectUpdatesFeedSuspense
              projectId={projectId}
              profileId={profileId}
              canModerate={canModerate}
              createdAt={createdAt}
            />
          </Suspense>
        </APIErrorBoundary>
      )}
    </QueryErrorResetBoundary>
  </div>
);

// An archived project takes no updates until a steward restores it.
const ProjectUpdatesComposerSlot = ({
  projectId,
  profileId,
  status,
}: {
  projectId: string;
  profileId: string;
  status: ProjectStatus;
}) => {
  const t = useTranslations('projects.archive');

  if (status === 'archived') {
    return <p className="text-muted-foreground">{t('composerOff')}</p>;
  }

  return (
    <ProjectUpdateComposer
      projectId={projectId}
      profileId={profileId}
      status={status}
    />
  );
};

const ProjectUpdatesLoadError = ({ onRetry }: { onRetry: () => void }) => {
  const t = useTranslations();

  return (
    <div className="flex items-center justify-between gap-2">
      <p role="alert" className="text-sm text-muted-foreground">
        {t('projects.updates.loadError')}
      </p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {t('Try again')}
      </Button>
    </div>
  );
};
