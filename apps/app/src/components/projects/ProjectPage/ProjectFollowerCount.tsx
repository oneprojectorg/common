import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { ProfileRelationshipType } from '@op/api/encoders';
import { BadgeNumber } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import { Skeleton } from '@op/sense/Skeleton';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

/**
 * "N followers" on the cover band. A press opens the Followers tab. The count
 * is announced when it changes, for example after a follow.
 */
export const ProjectFollowerCount = ({
  profileId,
  hasCover,
  onSelect,
}: {
  profileId: string;
  /** The band shows a cover photo, so the underline takes its on-photo color. */
  hasCover: boolean;
  onSelect: () => void;
}) => (
  <span aria-live="polite">
    <ProjectFollowerCountBoundary
      fallback={<Skeleton className="inline-block h-4 w-20" />}
    >
      <ProjectFollowerCountSuspense
        profileId={profileId}
        hasCover={hasCover}
        onSelect={onSelect}
      />
    </ProjectFollowerCountBoundary>
  </span>
);

/** The follower count as a badge, for the Followers tab. */
export const ProjectFollowerCountBadge = ({
  profileId,
}: {
  profileId: string;
}) => (
  <ProjectFollowerCountBoundary fallback={null}>
    <ProjectFollowerCountBadgeSuspense profileId={profileId} />
  </ProjectFollowerCountBoundary>
);

/**
 * The project's followers. The Followers tab reads the same query, so the
 * count, the badge and the list come from one request.
 */
export const useProjectFollowersSuspense = (profileId: string) => {
  const [relationships] = trpc.profile.getRelationships.useSuspenseQuery({
    targetProfileId: profileId,
    types: [ProfileRelationshipType.FOLLOWING],
  });

  // The same rows the Followers list renders: it drops a row without a source
  // profile.
  return (relationships.following ?? []).filter(
    (relationship) => relationship.sourceProfile,
  );
};

const ProjectFollowerCountBoundary = ({
  fallback,
  children,
}: {
  fallback: ReactNode;
  children: ReactNode;
}) => (
  <APIErrorBoundary fallbacks={{ default: () => null }}>
    <Suspense fallback={fallback}>{children}</Suspense>
  </APIErrorBoundary>
);

const ProjectFollowerCountSuspense = ({
  profileId,
  hasCover,
  onSelect,
}: {
  profileId: string;
  hasCover: boolean;
  onSelect: () => void;
}) => {
  const t = useTranslations('projects.page');
  const followers = useProjectFollowersSuspense(profileId);

  return (
    <Button
      variant="bare"
      className={cn(
        'underline underline-offset-3',
        hasCover ? 'decoration-hero-foreground/60' : 'decoration-input',
      )}
      onClick={onSelect}
    >
      {t('followerCount', { count: followers.length })}
    </Button>
  );
};

const ProjectFollowerCountBadgeSuspense = ({
  profileId,
}: {
  profileId: string;
}) => {
  const followers = useProjectFollowersSuspense(profileId);

  return <BadgeNumber variant="secondary">{followers.length}</BadgeNumber>;
};
