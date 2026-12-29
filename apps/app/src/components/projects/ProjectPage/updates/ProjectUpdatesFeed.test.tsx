// @vitest-environment jsdom
import type { AppRouter } from '@op/api';
import { trpc } from '@op/api/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TRPCClientError, type TRPCLink } from '@trpc/client';
import { observable } from '@trpc/server/observable';
import { NextIntlClientProvider } from 'next-intl';
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../lib/i18n/dictionaries/en.json';
import { ProjectUpdates } from '../ProjectUpdates';
import { defaultPhasesFixture, statusFixture } from '../projectFixture';

vi.mock('@/utils/UserProvider', () => ({
  useUser: () => ({ user: undefined }),
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

vi.mock('@/components/PostFeed', () => ({
  PostItem: ({
    post,
    nameSuffix,
    timestampSuffix,
  }: {
    post: { content: string };
    nameSuffix?: ReactNode;
    timestampSuffix?: ReactNode;
  }) => (
    <p>
      {post.content}
      {nameSuffix}
      {timestampSuffix}
    </p>
  ),
  PostFeedSkeleton: () => null,
  usePostFeedActions: () => ({ handleLikeClick: vi.fn() }),
}));

const CREATED_AT = '2026-12-01T10:00:00.000Z';

const STEWARD = {
  id: 'steward-1',
  name: 'Garden Club',
  slug: 'garden-club',
  type: 'org',
};

const PAGES: Record<string, { items: unknown[]; next: string | null }> = {
  first: {
    items: [
      {
        id: 'post-3',
        content: 'Third update',
        createdAt: '2026-12-05T10:00:00.000Z',
      },
      {
        id: 'post-2',
        content: 'Second update',
        createdAt: '2026-12-04T10:00:00.000Z',
      },
    ],
    next: 'page-2',
  },
  'page-2': {
    items: [
      {
        id: 'post-reason',
        content: 'The site closed.',
        createdAt: '2026-12-03T10:00:00.000Z',
        profile: STEWARD,
      },
      {
        id: 'post-1',
        content: 'First update',
        createdAt: '2026-12-02T10:00:00.000Z',
      },
    ],
    next: null,
  },
};

// The third update moved the project; the others were posted before it
// started. The reason archived it, and a restore followed on page two.
const STATUSES: Record<string, unknown> = {
  'post-3': { status: statusFixture('in_progress'), isStatusChange: true },
  'post-2': { status: statusFixture('not_started'), isStatusChange: false },
  'post-reason': { status: statusFixture('archived'), isStatusChange: true },
  'post-1': { status: statusFixture('not_started'), isStatusChange: false },
};

const RESTORE = {
  type: 'restored',
  id: 'restore-1',
  createdAt: '2026-12-03T12:00:00.000Z',
  createdByProfile: STEWARD,
};

const statusInput = (input: unknown) => {
  if (
    typeof input === 'object' &&
    input !== null &&
    'postIds' in input &&
    Array.isArray(input.postIds)
  ) {
    return {
      postIds: input.postIds.map(String),
      until: 'until' in input ? input.until : undefined,
      since: 'since' in input ? input.since : undefined,
    };
  }
  return { postIds: [], until: undefined, since: undefined };
};

/** The windows each listStatusUpdates call asked for. */
const windows: Array<{ since: unknown; until: unknown }> = [];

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
      if (op.path === 'projects.listStatusUpdates') {
        const { postIds, since, until } = statusInput(op.input);
        windows.push({ since, until });
        const items = postIds.map((postId) => ({
          type: 'post',
          postId,
          ...(typeof STATUSES[postId] === 'object' ? STATUSES[postId] : {}),
        }));
        // The restore falls between the third update's page and the reason.
        const data = { items: until ? [RESTORE, ...items] : items };
        observer.next({ result: { type: 'data', data } });
        observer.complete();
        return;
      }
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

const renderUpdates = (
  createdAt?: string,
  creators?: ComponentProps<typeof ProjectUpdates>['creators'],
  origin?: ComponentProps<typeof ProjectUpdates>['origin'],
) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  const trpcClient = trpc.createClient({ links: [serverLink] });

  return render(
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="en" messages={en}>
          <ProjectUpdates
            projectId="project-1"
            profileId="project-profile"
            status={statusFixture('in_progress')}
            phase={statusFixture('in_progress')}
            onHold={false}
            phases={defaultPhasesFixture}
            updateAuthors={[]}
            canModerate={false}
            createdAt={createdAt}
            creators={creators}
            origin={origin}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>
    </trpc.Provider>,
    { wrapper: withNuqsTestingAdapter() },
  );
};

describe('the project updates feed', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', VisibleIntersectionObserver);
    server.isEmpty = false;
    server.requests = { first: 0, 'page-2': 0 };
    server.failures = { first: 0, 'page-2': 0 };
    windows.length = 0;
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('lists every page in the order the API gives, then the created row', async () => {
    renderUpdates(CREATED_AT);

    expect(await screen.findByText('Project created')).toBeTruthy();
    await waitFor(() =>
      expect(
        screen.getAllByRole('listitem').map((row) => row.textContent),
      ).toEqual([
        expect.stringContaining('Third update'),
        expect.stringContaining('Second update'),
        expect.stringContaining('restored this project'),
        expect.stringContaining('archived this project'),
        expect.stringContaining('First update'),
        expect.stringContaining('Project created'),
      ]),
    );
    expect(screen.getByText('4 updates loaded')).toBeTruthy();
  });

  it('names the creators on the created row, each a link to its profile', async () => {
    renderUpdates(CREATED_AT, [
      { id: 'org-1', name: 'Garden Club', slug: 'garden-club', type: 'org' },
      { id: 'org-2', name: 'Tool Trust', slug: 'tool-trust', type: 'org' },
    ]);

    const row = await screen.findByText(/created this project/);
    expect(row.textContent).toBe(
      'Garden Club and Tool Trust created this project',
    );
    expect(
      screen.getByRole('link', { name: 'Tool Trust' }).getAttribute('href'),
    ).toBe('/org/tool-trust');
  });

  it('says which update moved the project, and the phase each other update was posted in', async () => {
    renderUpdates(CREATED_AT);

    await waitFor(() =>
      expect(
        screen.getAllByRole('listitem').map((row) => row.textContent),
      ).toEqual([
        'Third update moved this to In progress',
        'Second update · Not started',
        expect.stringContaining('Garden Club restored this project'),
        expect.stringContaining(
          'Garden Club archived this projectThe site closed.',
        ),
        'First update · Not started',
        expect.stringContaining('Project created'),
      ]),
    );
  });

  it('asks each page for the archive and restore lines between its oldest post and the page before', async () => {
    renderUpdates(CREATED_AT);

    await screen.findByText('Project created');
    await waitFor(() =>
      expect(windows).toEqual(
        expect.arrayContaining([
          { since: '2026-12-04T10:00:00.000Z', until: undefined },
          { since: undefined, until: '2026-12-04T10:00:00.000Z' },
        ]),
      ),
    );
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

  it('ends a project from a proposal with the started, outcome and submitted rows', async () => {
    renderUpdates(
      CREATED_AT,
      [{ id: 'org-1', name: 'Garden Club', slug: 'garden-club', type: 'org' }],
      {
        process: {
          id: 'process-1',
          name: 'Park Grants',
          slug: 'park-grants',
          isRunByOrganization: true,
          organizationName: 'Garden Club',
        },
        proposals: [
          {
            id: 'proposal-1',
            profileId: 'proposal-profile-1',
            title: 'Shade Sails',
            submittedAt: '2026-10-01T10:00:00.000Z',
            submittedBy: {
              id: 'person-1',
              name: 'Maya Okafor',
              slug: 'maya',
              type: 'individual',
              isAnonymous: false,
            },
            selectedAt: '2026-11-16T10:00:00.000Z',
            voteCount: 12,
          },
        ],
      },
    );

    await waitFor(() =>
      expect(
        screen
          .getAllByRole('listitem')
          .slice(-3)
          .map((row) => row.textContent),
      ).toEqual([
        expect.stringContaining(
          'Garden Club turned the proposal into a project',
        ),
        expect.stringContaining('Selected with 12 votes'),
        expect.stringContaining(
          'Maya Okafor submitted this as an idea to Park Grants',
        ),
      ]),
    );
    expect(screen.queryByText(/created this project/)).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Maya Okafor' }).getAttribute('href'),
    ).toBe('/profile/maya');
    expect(
      screen.getByRole('link', { name: 'Park Grants' }).getAttribute('href'),
    ).toBe('/decisions/park-grants');
  });

  it('says there is nothing yet when there are no posts and no created date', async () => {
    server.isEmpty = true;
    renderUpdates();

    expect(await screen.findByText('Nothing here yet')).toBeTruthy();
  });
});
