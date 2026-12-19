import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { Button } from '@op/sense/Button';
import { QueryErrorResetBoundary } from '@tanstack/react-query';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { PostFeedSkeleton } from '@/components/PostFeed';

import { ProjectUpdateComposer } from './updates/ProjectUpdateComposer';
import { ProjectUpdatesFeedSuspense } from './updates/ProjectUpdatesFeed';

/** The body of the Updates column: the composer and the timeline. */
export const ProjectUpdates = ({
  profileId,
  canPost,
  canModerate,
  createdAt,
}: {
  /** The project's profile, which the updates feed reads. */
  profileId: string;
  /** Whether the viewer can post an update. */
  canPost: boolean;
  /** Whether the viewer may delete any update or reply. */
  canModerate: boolean;
  /** When the project was created. Omit to show no created row. */
  createdAt?: string;
}) => (
  <div className="flex flex-col gap-6">
    {canPost ? <ProjectUpdateComposer profileId={profileId} /> : null}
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
