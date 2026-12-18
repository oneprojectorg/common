// @vitest-environment jsdom
import type { AppRouter } from '@op/api';
import { trpc } from '@op/api/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TRPCClientError, type TRPCLink } from '@trpc/client';
import { observable } from '@trpc/server/observable';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../lib/i18n/dictionaries/en.json';
import { ProjectUpdates } from '../ProjectUpdates';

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

const CREATED_AT = '2026-12-01T10:00:00.000Z';

const PAGES: Record<string, { items: unknown[]; next: string | null }> = {
  first: {
    items: [
      { id: 'post-3', content: 'Third update' },
      { id: 'post-2', content: 'Second update' },
    ],
    next: 'page-2',
  },
  'page-2': { items: [{ id: 'post-1', content: 'First update' }], next: null },
};

const requests: Record<string, number> = { first: 0, 'page-2': 0 };
const failures: Record<string, number> = { first: 0, 'page-2': 0 };

/** Requests per page, how many of the next requests for each page fail, and whether the profile has no posts. */
const server = { isEmpty: false, requests, failures };

const getPageKey = (input: unknown) => {
  if (
    typeof input === 'object' &&
    input !== null &&
    'cursor' in input &&
    typeof input.cursor === 'string'
  ) {
    return input.cursor;
  }
  return 'first';
};

const serverLink: TRPCLink<AppRouter> =
  () =>
  ({ op }) =>
    observable((observer) => {
      if (op.path !== 'posts.listProfilePosts') {
        observer.error(
          TRPCClientError.from(new Error(`Unexpected call: ${op.path}`)),
        );
        return;
      }
      const pageKey = getPageKey(op.input);
      server.requests[pageKey] = (server.requests[pageKey] ?? 0) + 1;
      const isFailure = (server.failures[pageKey] ?? 0) > 0;
      if (isFailure) {
        server.failures[pageKey] = (server.failures[pageKey] ?? 0) - 1;
      }
      // Answer on a later task, as a network does, so the feed renders its
      // loading state between the request and the answer.
      const timer = setTimeout(() => {
        if (isFailure) {
          observer.error(TRPCClientError.from(new Error('Server error')));
          return;
        }
        const page = server.isEmpty
          ? { items: [], next: null }
          : PAGES[pageKey];
        observer.next({ result: { type: 'data', data: page } });
        observer.complete();
      }, 5);

      return () => clearTimeout(timer);
    });

// The sentinel is always in view, so the feed asks for each page it can.
class VisibleIntersectionObserver {
  constructor(
    private readonly callback: (
      entries: Array<{ isIntersecting: boolean }>,
    ) => void,
  ) {}
  observe() {
    this.callback([{ isIntersecting: true }]);
  }
  unobserve() {}
  disconnect() {}
}

const renderUpdates = (createdAt?: string) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  const trpcClient = trpc.createClient({ links: [serverLink] });

  return render(
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="en" messages={en}>
          <ProjectUpdates
            profileId="project-profile"
            canPost={false}
            createdAt={createdAt}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>
    </trpc.Provider>,
  );
};

describe('the project updates feed', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', VisibleIntersectionObserver);
    server.isEmpty = false;
    server.requests = { first: 0, 'page-2': 0 };
    server.failures = { first: 0, 'page-2': 0 };
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('lists every page in the order the API gives, then the created row', async () => {
    renderUpdates(CREATED_AT);

    expect(await screen.findByText('Project created')).toBeTruthy();
    expect(
      screen.getAllByRole('listitem').map((row) => row.textContent),
    ).toEqual([
      'Third update',
      'Second update',
      'First update',
      expect.stringContaining('Project created'),
    ]);
    expect(screen.getByText('3 updates loaded')).toBeTruthy();
  });

  it('stops at a failed page and fetches it again on "Try again"', async () => {
    server.failures['page-2'] = 5;
    renderUpdates(CREATED_AT);

    expect(await screen.findByText('More updates did not load.')).toBeTruthy();
    expect(screen.queryByText('Project created')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(server.requests['page-2']).toBe(1);

    server.failures['page-2'] = 0;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('First update')).toBeTruthy();
    expect(server.requests['page-2']).toBe(2);
    expect(screen.queryByText('More updates did not load.')).toBeNull();
  });

  it('loads the first page again on "Try again" after it failed', async () => {
    server.failures.first = 1;
    renderUpdates(CREATED_AT);

    expect(await screen.findByText('The updates did not load.')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Third update')).toBeTruthy();
    expect(server.requests.first).toBe(2);
  });

  it('says there are no updates when there are no posts and no created date', async () => {
    server.isEmpty = true;
    renderUpdates();

    expect(await screen.findByText('No updates yet.')).toBeTruthy();
  });
});
