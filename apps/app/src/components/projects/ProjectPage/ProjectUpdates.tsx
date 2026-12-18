import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { PostFeedSkeleton } from '@/components/PostFeed';

import { ProjectUpdateComposer } from './updates/ProjectUpdateComposer';
import { ProjectUpdatesFeedSuspense } from './updates/ProjectUpdatesFeed';

/** The body of the Updates column: the composer and the timeline. */
export const ProjectUpdates = ({
  profileId,
  canPost,
  createdAt,
}: {
  /** The project's profile, which the updates feed reads. */
  profileId: string;
  /** Whether the viewer can post an update. */
  canPost: boolean;
  /** When the project was created. Omit to show no created row. */
  createdAt?: string;
}) => (
  <div className="flex flex-col gap-4">
    {canPost ? <ProjectUpdateComposer profileId={profileId} /> : null}
    <APIErrorBoundary
      fallbacks={{ default: () => <ProjectUpdatesLoadError /> }}
    >
      <Suspense fallback={<PostFeedSkeleton numPosts={2} />}>
        <ProjectUpdatesFeedSuspense
          profileId={profileId}
          createdAt={createdAt}
        />
      </Suspense>
    </APIErrorBoundary>
  </div>
);

const ProjectUpdatesLoadError = () => {
  const t = useTranslations('projects.updates');

  return (
    <p role="alert" className="text-sm text-muted-foreground">
      {t('loadError')}
    </p>
  );
};
