// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProjectFollowersList } from './ProjectFollowersList';

const { getRelationships, viewer } = vi.hoisted(() => ({
  getRelationships: vi.fn(),
  viewer: { profileId: 'profile-viewer' },
}));

vi.mock('@op/api/client', async () => {
  const { useSuspenseQuery } = await import('@tanstack/react-query');

  return {
    trpc: {
      profile: {
        getRelationships: {
          useSuspenseQuery: (input: { targetProfileId: string }) => {
            const query = useSuspenseQuery({
              queryKey: ['getRelationships', input],
              queryFn: () => getRelationships(input),
              retry: false,
            });

            return [query.data, query];
          },
        },
      },
    },
  };
});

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
}) => ({
  relationshipType: 'following',
  pending: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  sourceProfile: {
    id,
    name,
    slug: id,
    bio,
    avatarImage: null,
    type,
  },
});

const renderList = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={en}>
        <ProjectFollowersList
          projectId="project-1"
          profileId="profile-project"
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ProjectFollowersList', () => {
  it('shows the viewer first, then each follower by name, linked to their page', async () => {
    getRelationships.mockResolvedValue({
      following: [
        follower({ id: 'profile-c', name: 'Cora', type: 'individual' }),
        follower({
          id: 'profile-b',
          name: 'Beta Group',
          type: 'org',
          bio: 'Parks and gardens',
        }),
        follower({ id: 'profile-viewer', name: 'Zed', type: 'individual' }),
        {
          ...follower({ id: 'gone', name: 'Gone', type: 'org' }),
          sourceProfile: undefined,
        },
      ],
    });

    renderList();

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
    expect(getRelationships).toHaveBeenCalledWith({
      targetProfileId: 'profile-project',
      types: ['following'],
    });
    expect(screen.getByText(en.projects.page.followersNote)).toBeTruthy();
  });

  it('says so when the project has no followers', async () => {
    getRelationships.mockResolvedValue({ following: [] });

    renderList();

    expect(
      await screen.findByText(en.projects.page.followersEmpty),
    ).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
