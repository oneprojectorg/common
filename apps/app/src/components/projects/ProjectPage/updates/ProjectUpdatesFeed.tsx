import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import type {
  CommonUser,
  Post,
  ProjectTimelineItem,
  ProjectWithAccess,
} from '@op/api/encoders';
import type { ProjectStatus } from '@op/common/client';
import { PAGE_LIMIT, nextCursor } from '@op/common/client';
import { useInfiniteScroll } from '@op/hooks';
import { Button } from '@op/sense/Button';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@op/sense/Empty';
import { type ReactNode, Suspense } from 'react';
import { LuFolder } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PostFeedSkeleton, usePostFeedActions } from '@/components/PostFeed';

import { ProjectInlineStatus } from '../../ProjectInlineStatus';
import { useProjectStatusLabel } from '../../projectStatus';
import type { ProjectOrigin } from '../ProjectHistoryCard';
import type { ProjectSteward } from '../ProjectStewardLink';
import { ProjectStewardNames } from '../ProjectStewardNames';
import { ProjectOriginTimelineRows } from './ProjectOriginTimelineRows';
import { ProjectStatusTimelineRow } from './ProjectStatusTimelineRow';
import { ProjectTimelineSystemRow } from './ProjectTimelineSystemRow';
import { ProjectUpdatePost } from './ProjectUpdatePost';

type ProjectUpdateStatus = {
  status: ProjectStatus;
  isStatusChange: boolean;
  hold: 'put_on_hold' | 'resumed' | 'on_hold' | null;
};

type ProjectUpdatesPageProps = {
  projectId: string;
  posts: Post[];
  /** The creation time of the page's oldest post. Omit on the last page. */
  since?: string;
  /** The creation time of the previous page's oldest post. Omit on the first page. */
  until?: string;
  user?: CommonUser;
  onLikeClick: (postId: string) => Promise<unknown>;
  canModerate: boolean;
  /** The steward organization the viewer replies as. Omit to reply as themselves. */
  replyAuthor?: ProjectSteward;
};

/**
 * The project timeline, newest first: the posts on the project's profile, the
 * archive and restore lines in their place, then the created row, or the
 * rows of the proposals the project came from, once the last page has loaded. Each update shows the status it moved the project to,
 * or the status the project had when it was posted.
 */
export const ProjectUpdatesFeedSuspense = ({
  projectId,
  profileId,
  canModerate,
  createdAt,
  creators = [],
  origin,
  replyAuthor,
}: {
  projectId: string;
  profileId: string;
  /** Whether the viewer may delete any update or reply. */
  canModerate: boolean;
  /** The steward organization the viewer replies as. Omit to reply as themselves. */
  replyAuthor?: ProjectSteward;
  /** When the project was created. Omit to show no created row. */
  createdAt?: string;
  /** Who the created row names. Omit or leave empty for no name. */
  creators?: ProjectWithAccess['creators'];
  /** The proposals a project came from, whose rows replace the created row. Omit for none. */
  origin?: ProjectOrigin;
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
  const isEmpty =
    posts.length === 0 && !isCreatedRowShown && !origin && !hasNextPage;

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
          {getPageWindows(paginatedPosts.pages).map((window, pageIndex) => (
            <ProjectUpdatesPage
              key={pageIndex}
              projectId={projectId}
              posts={window.posts}
              since={window.since}
              until={window.until}
              user={user}
              onLikeClick={handleLikeClick}
              canModerate={canModerate}
              replyAuthor={replyAuthor}
            />
          ))}
          {origin && !hasNextPage ? (
            <ProjectOriginTimelineRows
              origin={origin}
              createdAt={createdAt}
              creators={creators}
            />
          ) : null}
          {!origin && isCreatedRowShown && createdAt ? (
            <li>
              <ProjectTimelineSystemRow
                icon={<LuFolder className="size-5" />}
                dateTime={createdAt}
              >
                {creators.length > 0
                  ? t.rich('createdByEvent', {
                      names: () => (
                        <ProjectStewardNames
                          stewards={creators}
                          linkClassName="text-primary underline underline-offset-2"
                        />
                      ),
                    })
                  : t('createdEvent')}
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

// The server orders the page's posts and its archive and restore lines
// together, so the page renders its items in the order they come.
const ProjectUpdatesPageSuspense = (props: ProjectUpdatesPageProps) => {
  const [{ items }] = trpc.projects.listStatusUpdates.useSuspenseQuery({
    projectId: props.projectId,
    postIds: props.posts.map(({ id }) => id),
    since: props.since,
    until: props.until,
  });
  const postsById = new Map(props.posts.map((post) => [post.id, post]));

  return items.map((item) => (
    <ProjectTimelineEntry
      key={item.type === 'post' ? item.postId : item.id}
      item={item}
      post={item.type === 'post' ? postsById.get(item.postId) : undefined}
      {...props}
    />
  ));
};

const ProjectTimelineEntry = ({
  item,
  post,
  ...props
}: ProjectUpdatesPageProps & {
  item: ProjectTimelineItem;
  /** The post of a post item. Undefined for an archive or a restore. */
  post?: Post;
}) => {
  if (item.type !== 'post') {
    return (
      <li>
        <ProjectStatusTimelineRow
          kind={item.type}
          actor={item.createdByProfile}
          dateTime={item.createdAt}
        />
      </li>
    );
  }

  if (!post) {
    return null;
  }

  // The archive's reason is a post, shown as the archive line with the
  // reason under it.
  if (
    item.isStatusChange &&
    item.status.kind === 'archived' &&
    post.createdAt
  ) {
    return (
      <li>
        <ProjectStatusTimelineRow
          kind="archived"
          actor={post.profile ?? null}
          note={post.content}
          dateTime={post.createdAt}
        />
      </li>
    );
  }

  return <ProjectUpdateItem {...props} post={post} updateStatus={item} />;
};

const ProjectUpdateItems = ({ posts, ...props }: ProjectUpdatesPageProps) =>
  posts.map((post) => (
    <ProjectUpdateItem key={post.id} {...props} posts={posts} post={post} />
  ));

const ProjectUpdateItem = ({
  post,
  user,
  onLikeClick,
  canModerate,
  replyAuthor,
  updateStatus,
}: ProjectUpdatesPageProps & {
  post: Post;
  /** The post's status. Omit while it is not known. */
  updateStatus?: ProjectUpdateStatus;
}) => {
  const getStatusLabel = useProjectStatusLabel();
  const statusLabel = updateStatus
    ? getStatusLabel(updateStatus.status)
    : undefined;

  return (
    <li>
      <ProjectUpdatePost
        post={post}
        user={user}
        onLikeClick={onLikeClick}
        statusChange={
          updateStatus?.isStatusChange ? (
            <ProjectStatusChange
              status={updateStatus.status}
              hold={updateStatus.hold}
            />
          ) : undefined
        }
        phase={updateStatus?.isStatusChange ? undefined : statusLabel}
        isOnHold={updateStatus?.hold === 'on_hold'}
        canModerate={canModerate}
        replyAuthor={replyAuthor}
      />
    </li>
  );
};

/** What an update did: put the project on hold, resumed it, or moved it. */
const ProjectStatusChange = ({
  status,
  hold,
}: Pick<ProjectUpdateStatus, 'status' | 'hold'>) => {
  const t = useTranslations('projects');
  let change: ReactNode;

  if (hold === 'put_on_hold') {
    change = t('updates.putOnHoldSuffix');
  } else if (hold === 'resumed') {
    change = t('updates.resumedSuffix');
  } else {
    change = t.rich('updates.statusChangedSuffix', {
      status: () => <ProjectInlineStatus status={status} />,
    });
  }

  return <span className="font-normal"> {change}</span>;
};

/**
 * Each page's posts and the dates that bound it, so a page reads the archive
 * and restore lines that fall between its oldest post and the page before.
 */
const getPageWindows = (
  pages: Array<{ items: Post[]; next: string | null }>,
) => {
  let until: string | undefined;

  return pages.map((page) => {
    const oldest = page.items.at(-1)?.createdAt ?? undefined;
    const window = {
      posts: page.items,
      since: page.next ? oldest : undefined,
      until,
    };
    until = oldest ?? until;
    return window;
  });
};
