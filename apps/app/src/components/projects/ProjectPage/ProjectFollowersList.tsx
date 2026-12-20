import { useTrackPageView } from '@/hooks/useTrackPageView';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useMaybeUser } from '@/utils/UserProvider';
import { useInfiniteScroll } from '@op/hooks';
import { Button } from '@op/sense/Button';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@op/sense/Empty';
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense } from 'react';
import { LuUsers } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProjectFollowerCard } from './ProjectFollowerCard';
import { useProjectFollowersSuspense } from './ProjectFollowerCount';

/**
 * The Followers tab: a note, then a card for each follower, the viewer first.
 * The next page loads at the end of the scroll.
 */
export const ProjectFollowersList = ({ projectId }: { projectId: string }) => {
  const t = useTranslations('projects.page');
  useTrackPageView('project_followers_viewed', { project_id: projectId }, [
    projectId,
  ]);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('followersNote')}</p>
      <APIErrorBoundary fallbacks={{ default: () => null }}>
        <Suspense fallback={<ProjectFollowersListSkeleton />}>
          <ProjectFollowersListSuspense projectId={projectId} />
        </Suspense>
      </APIErrorBoundary>
    </div>
  );
};

const ProjectFollowersListSuspense = ({ projectId }: { projectId: string }) => {
  const t = useTranslations('projects.page');
  const tRoot = useTranslations();
  const viewerProfileId = useMaybeUser()?.currentProfile?.id;
  const [
    { pages },
    { fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError },
  ] = useProjectFollowersSuspense(projectId);

  // The query client does not retry, so after a failed page `hasNextPage`
  // stays true and the sentinel would fetch again with no end.
  const { ref, shouldShowTrigger } = useInfiniteScroll<HTMLDivElement>(
    fetchNextPage,
    { hasNextPage, isFetchingNextPage, enabled: !isFetchNextPageError },
  );

  const followers = pages.flatMap((page) => page.items);

  if (followers.length === 0) {
    return (
      <Empty className="px-0 pt-8 pb-2">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LuUsers aria-hidden />
          </EmptyMedia>
          <EmptyTitle>{t('followersEmpty')}</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        {followers.map((follower) => (
          <li key={follower.id}>
            <ProjectFollowerCard
              follower={follower}
              isViewer={follower.id === viewerProfileId}
            />
          </li>
        ))}
      </ul>
      <div aria-live="polite">
        {isFetchNextPageError ? (
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {t('followersLoadMoreError')}
            </p>
            <Button
              variant="outline"
              size="sm"
              loading={isFetchingNextPage}
              onClick={() => void fetchNextPage()}
            >
              {tRoot('Try again')}
            </Button>
          </div>
        ) : null}
        {!isFetchNextPageError && pages.length > 1 ? (
          <p className="sr-only">
            {t('followersLoadedCount', { count: followers.length })}
          </p>
        ) : null}
      </div>
      {shouldShowTrigger ? (
        <div ref={ref}>
          {isFetchingNextPage ? <ProjectFollowersListSkeleton /> : null}
        </div>
      ) : null}
    </div>
  );
};

const ProjectFollowersListSkeleton = () => (
  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
    <Skeleton className="h-20 w-full" />
    <Skeleton className="h-20 w-full" />
  </div>
);
