// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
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
  useMaybeUser: () => ({ currentProfile: { id: viewer.profileId } }),
}));

const follower = ({
  id,
  name,
  type,
}: {
  id: string;
  name: string;
  type: string;
}) => ({
  relationshipType: 'following',
  pending: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  sourceProfile: {
    id,
    name,
    slug: id,
    bio: null,
    avatarImage: null,
    type,
  },
});

const renderList = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={en}>
        <ProjectFollowersList profileId="profile-project" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ProjectFollowersList', () => {
  it('shows a card for each follower, by name, and marks the viewer', async () => {
    getRelationships.mockResolvedValue({
      following: [
        follower({ id: 'profile-b', name: 'Beta Group', type: 'org' }),
        follower({ id: 'profile-viewer', name: 'Ana', type: 'individual' }),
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
      `AAna${en.projects.page.followerViewerBadge}${en.Individual}`,
      `BBeta Group${en.Organization}`,
    ]);
    expect(getRelationships).toHaveBeenCalledWith({
      targetProfileId: 'profile-project',
      types: ['following'],
    });
    expect(screen.getByText(en.projects.page.followersNote)).toBeTruthy();
  });
});
