import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import type { CommonUser, Post } from '@op/api/encoders';
import type { ProjectStatus } from '@op/common/client';
import { PAGE_LIMIT, nextCursor } from '@op/common/client';
import { useInfiniteScroll } from '@op/hooks';
import { Button } from '@op/sense/Button';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@op/sense/Empty';
import { StatusDot } from '@op/sense/StatusDot';
import { Suspense } from 'react';
import { LuFolder } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PostFeedSkeleton, usePostFeedActions } from '@/components/PostFeed';

import {
  PROJECT_STATUS_INTENTS,
  PROJECT_STATUS_LABEL_KEYS,
} from '../../projectStatus';
import { ProjectTimelineSystemRow } from './ProjectTimelineSystemRow';
import { ProjectUpdatePost } from './ProjectUpdatePost';

type ProjectUpdateStatus = {
  status: ProjectStatus;
  isStatusChange: boolean;
};

type ProjectUpdatesPageProps = {
  projectId: string;
  posts: Post[];
  user?: CommonUser;
  onLikeClick: (postId: string) => Promise<unknown>;
  canModerate: boolean;
};

/**
 * The project timeline, newest first: the posts on the project's profile, then
 * the created row once the last page has loaded. Each update shows the status
 * it moved the project to, or the status the project had when it was posted.
 */
export const ProjectUpdatesFeedSuspense = ({
  projectId,
  profileId,
  canModerate,
  createdAt,
}: {
  projectId: string;
  profileId: string;
  /** Whether the viewer may delete any update or reply. */
  canModerate: boolean;
  /** When the project was created. Omit to show no created row. */
  createdAt?: string;
}) => {
  const t = useTranslations('projects.updates');
  const tRoot = useTranslations();
  const { user } = useUser();

  const [
    paginatedPosts,
    { fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError },
  ] = trpc.posts.listProfilePosts.useSuspenseInfiniteQuery(
    { profileId, limit: PAGE_LIMIT.md },
    { getNextPageParam: nextCursor },
  );
  const posts = paginatedPosts.pages.flatMap((page) => page.items);

  // The query client does not retry, so after a failed page `hasNextPage`
  // stays true and the sentinel would fetch again with no end.
  const { ref, shouldShowTrigger } = useInfiniteScroll<HTMLDivElement>(
    fetchNextPage,
    {
      hasNextPage,
      isFetchingNextPage,
      enabled: !isFetchNextPageError,
    },
  );

  const { handleLikeClick } = usePostFeedActions();

  const isCreatedRowShown = Boolean(createdAt) && !hasNextPage;
  const isEmpty = posts.length === 0 && !isCreatedRowShown && !hasNextPage;

  return (
    <div>
      {isEmpty ? (
        <Empty className="px-0 pt-8 pb-2">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LuFolder aria-hidden />
            </EmptyMedia>
            <EmptyTitle>{t('emptyTitle')}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col">
          {paginatedPosts.pages.map((page, pageIndex) => (
            <ProjectUpdatesPage
              key={pageIndex}
              projectId={projectId}
              posts={page.items}
              user={user}
              onLikeClick={handleLikeClick}
              canModerate={canModerate}
            />
          ))}
          {isCreatedRowShown && createdAt ? (
            <li>
              <ProjectTimelineSystemRow
                icon={<LuFolder className="size-5" />}
                dateTime={createdAt}
              >
                {t('createdEvent')}
              </ProjectTimelineSystemRow>
            </li>
          ) : null}
        </ul>
      )}

      <div className="flex items-center justify-between gap-2">
        <div aria-live="polite" className="min-w-0 flex-1">
          {paginatedPosts.pages.length > 1 ? (
            <p className="sr-only">
              {t('loadedCount', { count: posts.length })}
            </p>
          ) : null}
          {isFetchNextPageError ? (
            <p className="py-4 text-sm text-muted-foreground">
              {t('loadMoreError')}
            </p>
          ) : null}
        </div>
        {isFetchNextPageError ? (
          <Button
            variant="outline"
            size="sm"
            loading={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            {tRoot('Try again')}
          </Button>
        ) : null}
      </div>

      {shouldShowTrigger ? (
        <div ref={ref} className="flex justify-center py-4">
          {isFetchingNextPage ? <PostFeedSkeleton numPosts={1} /> : null}
        </div>
      ) : null}
    </div>
  );
};

// The statuses decorate the posts. While they load, or when they fail, the
// page shows its posts without them.
const ProjectUpdatesPage = (props: ProjectUpdatesPageProps) => {
  const postsWithoutStatus = <ProjectUpdateItems {...props} />;

  return (
    <APIErrorBoundary fallbacks={{ default: () => postsWithoutStatus }}>
      <Suspense fallback={postsWithoutStatus}>
        <ProjectUpdatesPageSuspense {...props} />
      </Suspense>
    </APIErrorBoundary>
  );
};

const ProjectUpdatesPageSuspense = (props: ProjectUpdatesPageProps) => {
  const [{ items }] = trpc.projects.listStatusUpdates.useSuspenseQuery({
    projectId: props.projectId,
    postIds: props.posts.map(({ id }) => id),
  });
  const statuses = new Map(
    items.map(({ postId, ...status }) => [postId, status]),
  );

  return <ProjectUpdateItems {...props} statuses={statuses} />;
};

const ProjectUpdateItems = ({
  posts,
  user,
  onLikeClick,
  canModerate,
  statuses,
}: ProjectUpdatesPageProps & {
  /** The status of each post, by post id. Omit while it is not known. */
  statuses?: Map<string, ProjectUpdateStatus>;
}) => {
  const tProjects = useTranslations('projects');

  return posts.map((post) => {
    const updateStatus = statuses?.get(post.id);
    const statusLabel = updateStatus
      ? tProjects(PROJECT_STATUS_LABEL_KEYS[updateStatus.status])
      : undefined;

    return (
      <li key={post.id}>
        <ProjectUpdatePost
          post={post}
          user={user}
          onLikeClick={onLikeClick}
          statusChange={
            updateStatus?.isStatusChange ? (
              <ProjectStatusChange status={updateStatus.status} />
            ) : undefined
          }
          phase={updateStatus?.isStatusChange ? undefined : statusLabel}
          canModerate={canModerate}
        />
      </li>
    );
  });
};

const ProjectStatusChange = ({ status }: { status: ProjectStatus }) => {
  const t = useTranslations('projects');

  return (
    <span className="font-normal text-muted-foreground">
      {' '}
      {t.rich('updates.statusChangedSuffix', {
        status: () => (
          <StatusDot
            intent={PROJECT_STATUS_INTENTS[status]}
            className="inline-flex align-baseline text-foreground"
          >
            {t(PROJECT_STATUS_LABEL_KEYS[status])}
          </StatusDot>
        ),
      })}
    </span>
  );
};
