import { useTrackPageView } from '@/hooks/useTrackPageView';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useMaybeUser } from '@/utils/UserProvider';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@op/sense/Empty';
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense } from 'react';
import { LuUsers } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProjectFollowerCard } from './ProjectFollowerCard';
import { useProjectFollowersSuspense } from './ProjectFollowerCount';

/** The Followers tab: a note, then a card for each follower. */
export const ProjectFollowersList = ({
  projectId,
  profileId,
}: {
  projectId: string;
  profileId: string;
}) => {
  const t = useTranslations('projects.page');
  useTrackPageView('project_followers_viewed', { project_id: projectId }, [
    projectId,
  ]);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('followersNote')}</p>
      <APIErrorBoundary fallbacks={{ default: () => null }}>
        <Suspense fallback={<ProjectFollowersListSkeleton />}>
          <ProjectFollowersListSuspense profileId={profileId} />
        </Suspense>
      </APIErrorBoundary>
    </div>
  );
};

const ProjectFollowersListSuspense = ({ profileId }: { profileId: string }) => {
  const t = useTranslations('projects.page');
  const viewerProfileId = useMaybeUser()?.currentProfile?.id;
  // The viewer comes first, then the others by name. The query returns every
  // follower, so this sorts the whole list.
  const followers = useProjectFollowersSuspense(profileId)
    .flatMap((relationship) =>
      relationship.sourceProfile ? [relationship.sourceProfile] : [],
    )
    .sort(
      (first, second) =>
        Number(second.id === viewerProfileId) -
          Number(first.id === viewerProfileId) ||
        first.name.localeCompare(second.name),
    );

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
  );
};

const ProjectFollowersListSkeleton = () => (
  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
    <Skeleton className="h-20 w-full" />
    <Skeleton className="h-20 w-full" />
  </div>
);
