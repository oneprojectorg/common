import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { nextCursor } from '@op/common/client';
import { BadgeNumber } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import { Skeleton } from '@op/sense/Skeleton';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { getProjectFollowersInput } from './projectPageSections';

/**
 * "N followers" on the cover band. A press opens the Followers tab. The count
 * is announced when it changes, for example after a follow.
 */
export const ProjectFollowerCount = ({
  projectId,
  hasCover,
  onSelect,
}: {
  projectId: string;
  /** The band shows a cover photo, so the underline takes its on-photo color. */
  hasCover: boolean;
  onSelect: () => void;
}) => (
  <span aria-live="polite">
    <ProjectFollowerCountBoundary
      fallback={<Skeleton className="inline-block h-4 w-20" />}
    >
      <ProjectFollowerCountSuspense
        projectId={projectId}
        hasCover={hasCover}
        onSelect={onSelect}
      />
    </ProjectFollowerCountBoundary>
  </span>
);

/** The follower count as a badge, for the Followers tab. */
export const ProjectFollowerCountBadge = ({
  projectId,
}: {
  projectId: string;
}) => (
  <ProjectFollowerCountBoundary fallback={null}>
    <ProjectFollowerCountBadgeSuspense projectId={projectId} />
  </ProjectFollowerCountBoundary>
);

/**
 * The project's followers, a page at a time, with their total. The Followers
 * tab reads the same query, so the count, the badge and the first page come
 * from one request.
 */
export const useProjectFollowersSuspense = (projectId: string) =>
  trpc.projects.listFollowers.useSuspenseInfiniteQuery(
    getProjectFollowersInput(projectId),
    { getNextPageParam: nextCursor },
  );

const useProjectFollowerTotalSuspense = (projectId: string) => {
  const [{ pages }] = useProjectFollowersSuspense(projectId);

  return pages[0]?.total ?? 0;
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
  projectId,
  hasCover,
  onSelect,
}: {
  projectId: string;
  hasCover: boolean;
  onSelect: () => void;
}) => {
  const t = useTranslations('projects.page');
  const total = useProjectFollowerTotalSuspense(projectId);

  return (
    <Button
      variant="bare"
      className={cn(
        'underline underline-offset-3',
        hasCover ? 'decoration-hero-foreground/60' : 'decoration-input',
      )}
      onClick={onSelect}
    >
      {t('followerCount', { count: total })}
    </Button>
  );
};

const ProjectFollowerCountBadgeSuspense = ({
  projectId,
}: {
  projectId: string;
}) => {
  const total = useProjectFollowerTotalSuspense(projectId);

  return <BadgeNumber variant="secondary">{total}</BadgeNumber>;
};
