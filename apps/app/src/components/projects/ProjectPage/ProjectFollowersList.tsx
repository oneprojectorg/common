import { getPublicUrl } from '@/utils';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useMaybeUser } from '@/utils/UserProvider';
import { Badge } from '@op/sense/Badge';
import { Card } from '@op/sense/Card';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { useProjectFollowersSuspense } from './ProjectFollowerCount';

interface ProjectFollower {
  id: string;
  name: string;
  type: string;
  avatarImage: { name: string | null } | null;
}

/** The Followers tab: a note, then a card for each follower. */
export const ProjectFollowersList = ({ profileId }: { profileId: string }) => {
  const t = useTranslations('projects.page');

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
  const viewerProfileId = useMaybeUser()?.currentProfile?.id;
  const followers = useProjectFollowersSuspense(profileId)
    .flatMap((relationship) =>
      relationship.sourceProfile ? [relationship.sourceProfile] : [],
    )
    .sort((first, second) => first.name.localeCompare(second.name));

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

const ProjectFollowerCard = ({
  follower,
  isViewer,
}: {
  follower: ProjectFollower;
  isViewer: boolean;
}) => {
  const t = useTranslations('projects.page');
  const tRoot = useTranslations();

  return (
    <Card className="min-h-20 flex-row items-center gap-4 px-4">
      <ProfileAvatar
        name={follower.name}
        src={getPublicUrl(follower.avatarImage?.name)}
        alt={follower.name}
        size="lg"
      />
      <div className="flex min-w-0 flex-col">
        <p className="flex min-w-0 items-center gap-2 text-base font-strong">
          <span
            dir="auto"
            className="min-w-0 truncate ltr:text-left rtl:text-right"
          >
            {follower.name}
          </span>
          {isViewer ? (
            <Badge variant="accent">{t('followerViewerBadge')}</Badge>
          ) : null}
        </p>
        <p className="text-sm text-muted-foreground">
          {follower.type === 'org'
            ? tRoot('Organization')
            : tRoot('Individual')}
        </p>
      </div>
    </Card>
  );
};

const ProjectFollowersListSkeleton = () => (
  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
    <Skeleton className="h-20 w-full" />
    <Skeleton className="h-20 w-full" />
  </div>
);
