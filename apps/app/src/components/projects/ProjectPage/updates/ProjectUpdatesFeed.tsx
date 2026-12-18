import { useUser } from '@/utils/UserProvider';
import { formatDate } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import { PAGE_LIMIT, nextCursor } from '@op/common/client';
import { useInfiniteScroll } from '@op/hooks';
import { Button } from '@op/sense/Button';
import { useLocale } from 'next-intl';
import { LuFolder } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import {
  DiscussionModalContainer,
  PostFeedSkeleton,
  usePostFeedActions,
} from '@/components/PostFeed';

import { ProjectTimelineSystemRow } from './ProjectTimelineSystemRow';
import { ProjectUpdatePost } from './ProjectUpdatePost';

/**
 * The project timeline, newest first: the posts on the project's profile, then
 * the created row once the last page has loaded.
 */
export const ProjectUpdatesFeedSuspense = ({
  profileId,
  createdAt,
}: {
  profileId: string;
  /** When the project was created. Omit to show no created row. */
  createdAt?: string;
}) => {
  const t = useTranslations('projects.updates');
  const tRoot = useTranslations();
  const locale = useLocale();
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

  const {
    discussionModal,
    handleLikeClick,
    handleCommentClick,
    handleModalClose,
  } = usePostFeedActions();

  return (
    <>
      <ul className="flex flex-col">
        {posts.map((post) => (
          <li key={post.id}>
            <ProjectUpdatePost
              post={post}
              user={user}
              onLikeClick={handleLikeClick}
              onCommentClick={handleCommentClick}
            />
          </li>
        ))}
        {createdAt && !hasNextPage ? (
          <li>
            <ProjectTimelineSystemRow
              icon={<LuFolder className="size-4" />}
              date={formatDate(createdAt, locale)}
            >
              {t('createdEvent')}
            </ProjectTimelineSystemRow>
          </li>
        ) : null}
      </ul>

      <div aria-live="polite">
        {isFetchingNextPage ? (
          <span className="sr-only">{t('loadingMore')}</span>
        ) : null}
        {isFetchNextPageError ? (
          <div className="flex items-center justify-between gap-2 py-4">
            <p className="text-sm text-muted-foreground">
              {t('loadMoreError')}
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
      </div>

      {shouldShowTrigger ? (
        <div ref={ref} className="flex justify-center py-4">
          {isFetchingNextPage ? <PostFeedSkeleton numPosts={1} /> : null}
        </div>
      ) : null}

      <DiscussionModalContainer
        discussionModal={discussionModal}
        onClose={handleModalClose}
      />
    </>
  );
};
