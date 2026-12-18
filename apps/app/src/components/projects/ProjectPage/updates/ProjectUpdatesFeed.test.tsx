// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../lib/i18n/dictionaries/en.json';
import { ProjectUpdatesFeedSuspense } from './ProjectUpdatesFeed';

const { feed, fetchNextPage, useInfiniteScroll } = vi.hoisted(() => ({
  feed: {
    hasNextPage: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
  },
  fetchNextPage: vi.fn(),
  useInfiniteScroll: vi.fn(
    (
      _fetchNextPage: () => void,
      options: { hasNextPage: boolean; enabled: boolean },
    ) => ({
      ref: () => {},
      shouldShowTrigger: options.hasNextPage && options.enabled,
    }),
  ),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    posts: {
      listProfilePosts: {
        useSuspenseInfiniteQuery: () => [
          {
            pages: [
              {
                items: [
                  { id: 'post-2', content: 'Second update' },
                  { id: 'post-1', content: 'First update' },
                ],
              },
            ],
          },
          { ...feed, fetchNextPage },
        ],
      },
    },
  },
}));

vi.mock('@op/hooks', () => ({ useInfiniteScroll }));

vi.mock('@/utils/UserProvider', () => ({
  useUser: () => ({ user: undefined }),
}));

vi.mock('@/components/PostFeed', () => ({
  PostItem: ({ post }: { post: { content: string } }) => <p>{post.content}</p>,
  PostFeedSkeleton: () => null,
  DiscussionModalContainer: () => null,
  usePostFeedActions: () => ({
    discussionModal: { isOpen: false },
    handleLikeClick: vi.fn(),
    handleCommentClick: vi.fn(),
    handleModalClose: vi.fn(),
  }),
}));

const renderFeed = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectUpdatesFeedSuspense
        profileId="project-profile"
        createdAt="2026-12-01T10:00:00.000Z"
      />
    </NextIntlClientProvider>,
  );

describe('ProjectUpdatesFeedSuspense', () => {
  beforeEach(() => {
    feed.hasNextPage = false;
    feed.isFetchingNextPage = false;
    feed.isFetchNextPageError = false;
    vi.clearAllMocks();
  });

  afterEach(cleanup);

  it('lists the posts in the order the API gives, then the created row', () => {
    renderFeed();

    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'Second update',
      'First update',
      expect.stringContaining('Project created'),
    ]);
  });

  it('holds back the created row while older pages are left', () => {
    feed.hasNextPage = true;

    renderFeed();

    expect(screen.queryByText('Project created')).toBeNull();
  });

  it('stops the sentinel and offers a retry when a later page fails', async () => {
    feed.hasNextPage = true;
    feed.isFetchNextPageError = true;

    renderFeed();

    expect(useInfiniteScroll).toHaveBeenLastCalledWith(
      fetchNextPage,
      expect.objectContaining({ enabled: false }),
    );
    expect(screen.getByText('More updates did not load.')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });
});
