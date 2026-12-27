// @vitest-environment jsdom
import type { ListedProject } from '@op/api/encoders';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing';
import type * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { statusFixture } from '../ProjectPage/projectFixture';
import { ProjectsList } from './index';

const project: ListedProject = {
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
  status: statusFixture('not_started'),
  onHold: false,
  statusUpdatedAt: null,
  updateCadence: null,
  nextUpdateDueOn: null,
  isUpdateOverdue: false,
  lastUpdatedAt: null,
  proposalCount: 0,
  amount: null,
  categories: [],
};

const {
  capture,
  fetchNextPage,
  infiniteScroll,
  listInput,
  listState,
  push,
  toast,
  account,
} = vi.hoisted(() => ({
  capture: vi.fn(),
  fetchNextPage: vi.fn(),
  infiniteScroll: vi.fn(),
  listInput: vi.fn(),
  listState: {
    isFetchNextPageError: false,
    isEmpty: false,
    hasArchived: false,
    /** Whether "All projects" has a project while the other tabs are empty. */
    allHasProjects: false,
    /** The processes whose selected proposals have no project yet. */
    processes: [] as Array<{
      processInstanceId: string;
      name: string;
      slug: string;
      heroImage: null;
      unconvertedProposalCount: number;
      selectedAt: string | null;
    }>,
  },
  push: vi.fn(),
  toast: vi.fn(),
  account: {
    currentProfileId: null,
    organizationUsers: [] as Array<{
      organization: {
        profile: { id: string; name: string; avatarImage: null };
      };
      permissions: { profile: { create: boolean } };
    }>,
  },
}));

vi.mock('@/utils/UserProvider', () => ({ useMaybeUser: () => account }));

vi.mock('@op/sense/Toast', () => ({ toast }));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/en/projects',
}));

vi.mock('posthog-js/react', () => ({ usePostHog: () => ({ capture }) }));

vi.mock('posthog-js', () => ({ default: { capture } }));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({ projects: { list: { reset: vi.fn() } } }),
    projects: {
      listProcessesWithUnconvertedProposals: {
        useSuspenseQuery: () => [{ items: listState.processes, next: null }],
      },
      list: {
        useSuspenseQuery: () => [
          { items: listState.hasArchived ? [project] : [], next: null },
        ],
        useSuspenseInfiniteQuery: (input: object) => {
          listInput(input);
          const isEmpty =
            listState.isEmpty &&
            !(
              listState.allHasProjects &&
              !('stewardedByCallerOrganizations' in input) &&
              !('followedByCaller' in input)
            );
          return [
            {
              pages: [
                {
                  items: isEmpty ? [] : [project],
                  next: isEmpty ? null : 'cursor',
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
  listState.hasArchived = false;
  listState.allHasProjects = false;
  listState.processes = [];
  account.organizationUsers = [];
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

  it('lists the projects the caller follows on "Following"', async () => {
    renderProjectsList();

    await userEvent
      .setup()
      .click(screen.getByRole('tab', { name: en.projects.list.followingTab }));

    expect(isSelected(en.projects.list.followingTab)).toBe(true);
    expect(listInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ followedByCaller: true }),
    );
    expect(capture).not.toHaveBeenCalled();
  });

  it('sends a caller who follows no project to "All projects" when a project exists', async () => {
    listState.isEmpty = true;
    listState.allHasProjects = true;
    renderProjectsList('?tab=following');

    expect(
      screen.getByRole('heading', {
        name: en.projects.list.followingEmptyTitle,
      }),
    ).toBeTruthy();

    await userEvent.setup().click(
      screen.getByRole('button', {
        name: en.projects.list.browseAllProjectsAction,
      }),
    );

    expect(isSelected(en.projects.list.allTab)).toBe(true);
  });

  it('offers no way to "All projects" from "Following" when no project exists', () => {
    listState.isEmpty = true;
    renderProjectsList('?tab=following');

    expect(
      screen.getByText(en.projects.list.followingEmptyDescription),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', {
        name: en.projects.list.browseAllProjectsAction,
      }),
    ).toBeNull();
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

    expect(isSelected(en.projects.list.followingTab)).toBe(true);
  });

  it('filters by the status in the URL, and clears the filter from the no-match state', async () => {
    listState.isEmpty = true;
    renderProjectsList('?status=dropped');

    expect(listInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ statusKinds: ['dropped'] }),
    );
    expect(
      screen.getByRole('heading', { name: en.projects.list.noMatchTitle }),
    ).toBeTruthy();
    expect(
      screen.getByText('Nothing on this tab has the status Dropped.'),
    ).toBeTruthy();

    await userEvent.setup().click(
      screen.getByRole('button', {
        name: en.projects.list.clearFilterAction,
      }),
    );

    expect(listInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ statusKinds: undefined }),
    );
  });

  it.each([
    [false, false],
    [true, true],
  ])(
    'offers Archived in the status filter when a project is archived: %j',
    async (hasArchived, isOffered) => {
      listState.hasArchived = hasArchived;
      renderProjectsList();

      await userEvent
        .setup()
        .click(screen.getByRole('combobox', { name: 'Status' }));

      expect(
        await screen.findByRole('option', { name: 'Dropped' }),
      ).toBeTruthy();
      expect(Boolean(screen.queryByRole('option', { name: 'Archived' }))).toBe(
        isOffered,
      );
    },
  );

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

  it('offers a person who may create in an organization to create a project from "Your projects"', async () => {
    listState.isEmpty = true;
    account.organizationUsers = [
      {
        organization: {
          profile: {
            id: 'garden-club',
            name: 'Garden Club',
            avatarImage: null,
          },
        },
        permissions: { profile: { create: true } },
      },
    ];
    renderProjectsList();

    expect(
      screen.getByRole('heading', {
        name: en.projects.list.yoursStewardEmptyTitle,
      }),
    ).toBeTruthy();
    const organizationName = screen.getByText('Garden Club');
    expect(organizationName.tagName).toBe('BDI');
    expect(organizationName.parentElement?.textContent).toBe(
      'Projects that Garden Club stewards show up here. Turn a selected proposal into a project, or start one from scratch.',
    );

    await userEvent.setup().click(
      screen.getByRole('button', {
        name: en.projects.list.createProjectAction,
      }),
    );

    expect(push).toHaveBeenCalledWith('/en/projects/new');
    expect(toast).not.toHaveBeenCalled();
  });

  it('tells a person who may create in no organization that organizations steward projects, and stays on the page', async () => {
    listState.isEmpty = true;
    renderProjectsList('?tab=all');

    await userEvent.setup().click(
      screen.getByRole('button', {
        name: en.projects.list.createProjectAction,
      }),
    );

    expect(toast).toHaveBeenCalledWith(
      en.projects.createWizard.noStewardTitle,
      { description: en.projects.createWizard.noStewardDescription },
    );
    expect(push).not.toHaveBeenCalled();
  });
  it('names the process that selected proposals today on an empty "All projects", and links to its results', async () => {
    listState.isEmpty = true;
    listState.processes = [
      {
        processInstanceId: 'process-1',
        name: 'Spring budget',
        slug: 'spring-budget',
        heroImage: null,
        unconvertedProposalCount: 4,
        selectedAt: new Date().toISOString(),
      },
    ];
    renderProjectsList('?tab=all');

    expect(
      screen.getByRole('heading', { name: en.projects.list.emptyTitle }),
    ).toBeTruthy();
    const processName = screen.getByText('Spring budget');
    expect(processName.tagName).toBe('BDI');
    expect(processName.parentElement?.textContent).toBe(
      'Spring budget selected 4 proposals today. Each one shows up here once it becomes a project.',
    );

    const seeResults = screen.getByRole('link', {
      name: en.projects.list.seeResultsAction,
    });
    expect(seeResults.getAttribute('href')).toContain(
      '/decisions/spring-budget/current',
    );
    await userEvent.setup().click(seeResults);

    expect(capture).toHaveBeenCalledWith('process_projects_setup_selected', {
      process_instance_id: 'process-1',
      unconverted_proposal_count: 4,
      source: 'projects_directory',
    });
  });

  it('keeps the plain empty "All projects" when the latest selection was not today', () => {
    listState.isEmpty = true;
    listState.processes = [
      {
        processInstanceId: 'process-1',
        name: 'Spring budget',
        slug: 'spring-budget',
        heroImage: null,
        unconvertedProposalCount: 4,
        selectedAt: '2026-01-02T10:00:00.000Z',
      },
    ];
    renderProjectsList('?tab=all');

    expect(screen.getByText(en.projects.list.emptyDescription)).toBeTruthy();
    expect(
      screen.queryByRole('link', { name: en.projects.list.seeResultsAction }),
    ).toBeNull();
  });
});
