import { useUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { PAGE_LIMIT, nextCursor } from '@op/common/client';
import { useInfiniteScroll } from '@op/hooks';
import { Button } from '@op/sense/Button';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@op/sense/Empty';
import { LuFolder } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PostFeedSkeleton, usePostFeedActions } from '@/components/PostFeed';

import { PROJECT_STATUS_LABEL_KEYS } from '../../projectStatus';
import { ProjectTimelineSystemRow } from './ProjectTimelineSystemRow';
import { ProjectUpdatePost } from './ProjectUpdatePost';

/**
 * The project timeline, newest first: the posts on the project's profile, then
 * the created row once the last page has loaded.
 */
export const ProjectUpdatesFeedSuspense = ({
  profileId,
  canModerate,
  createdAt,
}: {
  profileId: string;
  /** Whether the viewer may delete any update or reply. */
  canModerate: boolean;
  /** When the project was created. Omit to show no created row. */
  createdAt?: string;
}) => {
  const t = useTranslations('projects.updates');
  const tProjects = useTranslations('projects');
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
  // No project has a phase yet, so every update was posted while it had not started.
  const phase = tProjects(PROJECT_STATUS_LABEL_KEYS.notStarted);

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
          {posts.map((post) => (
            <li key={post.id}>
              <ProjectUpdatePost
                post={post}
                user={user}
                onLikeClick={handleLikeClick}
                phase={phase}
                canModerate={canModerate}
              />
            </li>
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
