// @vitest-environment jsdom
import type { ProjectFollower } from '@op/api/encoders';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import {
  ProjectFollowerCount,
  ProjectFollowerCountBadge,
} from './ProjectFollowerCount';
import { ProjectFollowersList } from './ProjectFollowersList';

const { listFollowers, scroll, viewer } = vi.hoisted(() => ({
  listFollowers: vi.fn(),
  scroll: { loadMore: (): unknown => null },
  viewer: { profileId: 'profile-viewer' },
}));

vi.mock('@op/api/client', async () => {
  const { useSuspenseInfiniteQuery } = await import('@tanstack/react-query');

  return {
    trpc: {
      projects: {
        listFollowers: {
          useSuspenseInfiniteQuery: (
            input: { projectId: string; limit: number },
            { getNextPageParam }: { getNextPageParam: (page: never) => null },
          ) => {
            const query = useSuspenseInfiniteQuery({
              queryKey: ['listFollowers', input],
              queryFn: ({ pageParam }) =>
                listFollowers({ ...input, cursor: pageParam }),
              initialPageParam: null,
              getNextPageParam,
              retry: false,
            });

            return [query.data, query];
          },
        },
      },
    },
  };
});

// The test stands in for the scroll: it calls the function the list gives
// to the sentinel.
vi.mock('@op/hooks', () => ({
  useInfiniteScroll: (fetchNextPage: () => unknown) => {
    scroll.loadMore = fetchNextPage;
    return { ref: vi.fn(), shouldShowTrigger: true };
  },
}));

vi.mock('@/utils/UserProvider', () => ({
  useMaybeUser: () => ({
    currentProfile: { id: viewer.profileId },
    isNetworkMember: true,
  }),
}));

vi.mock('posthog-js/react', () => ({
  usePostHog: () => ({ capture: vi.fn() }),
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: ComponentProps<'a'>) => <a {...props} />,
}));

const follower = ({
  id,
  name,
  type,
  bio = null,
}: {
  id: string;
  name: string;
  type: string;
  bio?: string | null;
}): ProjectFollower => ({
  id,
  name,
  slug: id,
  bio,
  avatarImage: null,
  type,
});

const renderWithProviders = (children: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={en}>
        {children}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ProjectFollowersList', () => {
  it('shows the followers in the order of the server, each linked to their page', async () => {
    listFollowers.mockResolvedValue({
      items: [
        follower({ id: 'profile-viewer', name: 'Zed', type: 'individual' }),
        follower({
          id: 'profile-b',
          name: 'Beta Group',
          type: 'org',
          bio: 'Parks and gardens',
        }),
        follower({ id: 'profile-c', name: 'Cora', type: 'individual' }),
      ],
      next: null,
      total: 3,
    });

    renderWithProviders(<ProjectFollowersList projectId="project-1" />);

    const items = await screen.findAllByRole('listitem');
    // The avatar's fallback initial comes before each name.
    expect(items.map((item) => item.textContent)).toEqual([
      `ZZed${en.projects.page.followerViewerBadge}`,
      'BBeta GroupParks and gardens',
      'CCora',
    ]);
    expect(
      screen.getAllByRole('link').map((link) => link.getAttribute('href')),
    ).toEqual([
      '/profile/profile-viewer',
      '/org/profile-b',
      '/profile/profile-c',
    ]);
    expect(listFollowers).toHaveBeenCalledWith({
      projectId: 'project-1',
      limit: 20,
      cursor: null,
    });
    expect(screen.getByText(en.projects.page.followersNote)).toBeTruthy();
  });

  it('adds the next page at the end of the scroll and says how many show', async () => {
    listFollowers.mockImplementation(({ cursor }: { cursor: string | null }) =>
      Promise.resolve(
        cursor === 'page-2'
          ? {
              items: [follower({ id: 'profile-d', name: 'Dee', type: 'org' })],
              next: null,
              total: 2,
            }
          : {
              items: [
                follower({ id: 'profile-c', name: 'Cora', type: 'individual' }),
              ],
              next: 'page-2',
              total: 2,
            },
      ),
    );

    renderWithProviders(<ProjectFollowersList projectId="project-1" />);
    expect(await screen.findAllByRole('listitem')).toHaveLength(1);

    await act(async () => {
      await scroll.loadMore();
    });

    await waitFor(() => {
      expect(
        screen.getAllByRole('listitem').map((item) => item.textContent),
      ).toEqual(['CCora', 'DDee']);
    });
    expect(listFollowers).toHaveBeenLastCalledWith({
      projectId: 'project-1',
      limit: 20,
      cursor: 'page-2',
    });
    expect(screen.getByText('2 followers shown')).toBeTruthy();
  });

  it('says so when the project has no followers', async () => {
    listFollowers.mockResolvedValue({ items: [], next: null, total: 0 });

    renderWithProviders(<ProjectFollowersList projectId="project-1" />);

    expect(
      await screen.findByText(en.projects.page.followersEmpty),
    ).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});

describe('ProjectFollowerCount', () => {
  it('counts every follower, not only the first page', async () => {
    listFollowers.mockResolvedValue({
      items: [follower({ id: 'profile-c', name: 'Cora', type: 'individual' })],
      next: 'page-2',
      total: 42,
    });

    renderWithProviders(
      <>
        <ProjectFollowerCount
          projectId="project-1"
          hasCover={false}
          onSelect={vi.fn()}
        />
        <ProjectFollowerCountBadge projectId="project-1" />
      </>,
    );

    expect(
      await screen.findByRole('button', { name: '42 followers' }),
    ).toBeTruthy();
    expect(screen.getByText('42')).toBeTruthy();
    expect(listFollowers).toHaveBeenCalledTimes(1);
  });
});
