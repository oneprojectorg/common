// @vitest-environment jsdom
import type { Project } from '@op/api/encoders';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing';
import type * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { ProjectsList } from './index';

const project: Project = {
  id: '00000000-0000-4000-8000-000000000001',
  profileId: '00000000-0000-4000-8000-000000000002',
  processInstanceId: null,
  name: 'Community garden',
  slug: 'community-garden',
  description: null,
  website: null,
  headerImage: null,
  location: null,
  stewards: [],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const { capture, fetchNextPage, infiniteScroll, listInput, listState } =
  vi.hoisted(() => ({
    capture: vi.fn(),
    fetchNextPage: vi.fn(),
    infiniteScroll: vi.fn(),
    listInput: vi.fn(),
    listState: { isFetchNextPageError: false, isEmpty: false },
  }));

vi.mock('posthog-js/react', () => ({ usePostHog: () => ({ capture }) }));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({ projects: { list: { reset: vi.fn() } } }),
    projects: {
      list: {
        useSuspenseInfiniteQuery: (input: unknown) => {
          listInput(input);
          return [
            {
              pages: [
                {
                  items: listState.isEmpty ? [] : [project],
                  next: listState.isEmpty ? null : 'cursor',
                },
              ],
            },
            {
              fetchNextPage,
              hasNextPage: true,
              isFetchingNextPage: false,
              isFetchNextPageError: listState.isFetchNextPageError,
            },
          ];
        },
      },
    },
  },
}));

vi.mock('@op/hooks', () => ({
  useInfiniteScroll: (
    _fetchNextPage: () => void,
    options: { enabled?: boolean },
  ) => {
    infiniteScroll(options);
    return { ref: vi.fn(), shouldShowTrigger: options.enabled !== false };
  },
}));

const renderProjectsList = (searchParams = '') =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectsList />
    </NextIntlClientProvider>,
    { wrapper: withNuqsTestingAdapter({ searchParams }) },
  );

const isSelected = (name: string) =>
  screen.getByRole('tab', { name }).getAttribute('aria-selected') === 'true';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  listState.isFetchNextPageError = false;
  listState.isEmpty = false;
});

describe('ProjectsList', () => {
  it('opens on the projects that the organizations of the caller steward', () => {
    renderProjectsList();

    expect(isSelected(en.projects.list.yoursTab)).toBe(true);
    expect(listInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ stewardedByCallerOrganizations: true }),
    );
  });

  it('lists every project on "All projects"', async () => {
    renderProjectsList();

    await userEvent
      .setup()
      .click(screen.getByRole('tab', { name: en.projects.list.allTab }));

    expect(isSelected(en.projects.list.allTab)).toBe(true);
    expect(listInput).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ stewardedByCallerOrganizations: true }),
    );
  });

  it('keeps the tab selected and records the demand for a tab that is not built', async () => {
    renderProjectsList('?tab=all');

    await userEvent
      .setup()
      .click(screen.getByRole('tab', { name: en.projects.list.followingTab }));

    expect(capture).toHaveBeenCalledWith('project_unbuilt_action_selected', {
      action: 'list_tab_following',
    });
    expect(isSelected(en.projects.list.allTab)).toBe(true);
  });

  it('sends a caller who stewards no project to the Following tab', async () => {
    listState.isEmpty = true;
    renderProjectsList();

    expect(
      screen.getByRole('heading', { name: en.projects.list.yoursEmptyTitle }),
    ).toBeTruthy();

    await userEvent.setup().click(
      screen.getByRole('button', {
        name: en.projects.list.seeFollowingAction,
      }),
    );

    expect(capture).toHaveBeenCalledWith('project_unbuilt_action_selected', {
      action: 'list_tab_following',
    });
  });

  it('stops loading more after a failed page and offers a retry', async () => {
    listState.isFetchNextPageError = true;
    renderProjectsList();

    expect(infiniteScroll).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    );
    expect(screen.getByText(en.projects.list.loadMoreError)).toBeTruthy();

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: en['Try again'] }));

    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it('links the empty state to the create-a-project flow', () => {
    listState.isEmpty = true;
    renderProjectsList();

    expect(
      screen
        .getByRole('link', { name: en.projects.list.createProjectAction })
        .getAttribute('href'),
    ).toBe('/projects/new');
  });
});
