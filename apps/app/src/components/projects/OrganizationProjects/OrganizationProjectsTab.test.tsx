// @vitest-environment jsdom
import type { ListedProject } from '@op/api/encoders';
import { Tabs, TabsList } from '@op/sense/Tabs';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { statusFixture } from '../ProjectPage/projectFixture';
import { OrganizationProjectsCard } from './OrganizationProjectsCard';
import { OrganizationProjectsHeroLink } from './OrganizationProjectsHeroLink';
import {
  ORGANIZATION_PROJECTS_TAB,
  OrganizationProjectsTabPanel,
  OrganizationProjectsTabTrigger,
} from './OrganizationProjectsTab';

const ORGANIZATION_PROFILE_ID = '00000000-0000-4000-8000-0000000000aa';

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

const { capture, push, flag, listInput, listState, account } = vi.hoisted(
  () => ({
    capture: vi.fn(),
    push: vi.fn(),
    flag: { isEnabled: true },
    listInput: vi.fn(),
    listState: { isEmpty: false },
    account: {
      currentProfileId: null,
      organizationUsers: [] as Array<{
        organization: {
          profile: { id: string; name: string; avatarImage: null };
        };
        permissions: { profile: { create: boolean } };
      }>,
    },
  }),
);

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: () => flag.isEnabled,
}));

vi.mock('@/utils/UserProvider', () => ({ useMaybeUser: () => account }));

vi.mock('@op/sense/Toast', () => ({ toast: vi.fn() }));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/en/org/an-organization',
}));

vi.mock('posthog-js/react', () => ({ usePostHog: () => ({ capture }) }));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

const getPage = (input: { statusKinds?: string[] }) => {
  listInput(input);
  const isEmpty = listState.isEmpty || input.statusKinds !== undefined;
  return {
    items: isEmpty ? [] : [project],
    next: null,
    total: isEmpty ? 0 : 12,
  };
};

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({ projects: { list: { reset: vi.fn() } } }),
    projects: {
      list: {
        useSuspenseQuery: (input: object) => [getPage(input)],
        useSuspenseInfiniteQuery: (input: object) => [
          { pages: [getPage(input)] },
          {
            fetchNextPage: vi.fn(),
            hasNextPage: false,
            isFetchingNextPage: false,
            isFetchNextPageError: false,
          },
        ],
      },
    },
  },
}));

vi.mock('@op/hooks', () => ({
  useInfiniteScroll: () => ({ ref: vi.fn(), shouldShowTrigger: false }),
}));

const renderWithIntl = (children: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      {children}
    </NextIntlClientProvider>,
  );

const renderTab = () =>
  renderWithIntl(
    <Tabs value={ORGANIZATION_PROJECTS_TAB}>
      <TabsList>
        <OrganizationProjectsTabTrigger />
      </TabsList>
      <OrganizationProjectsTabPanel
        profileId={ORGANIZATION_PROFILE_ID}
        organizationName="An organization"
      />
    </Tabs>,
  );

const renderCard = () =>
  renderWithIntl(
    <OrganizationProjectsCard
      profileId={ORGANIZATION_PROFILE_ID}
      slug="an-organization"
    />,
  );

const renderHeroLink = () =>
  renderWithIntl(
    <OrganizationProjectsHeroLink
      profileId={ORGANIZATION_PROFILE_ID}
      slug="an-organization"
    />,
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  flag.isEnabled = true;
  listState.isEmpty = false;
  account.organizationUsers = [];
});

describe('OrganizationProjectsTab', () => {
  it('adds no tab, no card and no hero link while the projects flag is off', () => {
    flag.isEnabled = false;
    renderTab();
    renderCard();
    renderHeroLink();

    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('tabpanel')).toBeNull();
    expect(screen.queryByText(project.name)).toBeNull();
    expect(listInput).not.toHaveBeenCalled();
  });

  it('lists the projects the organization stewards, last updated first, under their count, and records the view', () => {
    renderTab();

    expect(
      screen.getByRole('tab', { name: en.projects.organization.tabLabel }),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: '12 projects' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Community garden/ })).toBeTruthy();
    expect(listInput).toHaveBeenCalledWith(
      expect.objectContaining({
        stewardProfileId: ORGANIZATION_PROFILE_ID,
        orderBy: 'lastUpdated',
        limit: expect.any(Number),
      }),
    );
    expect(capture).toHaveBeenCalledWith('organization_projects_viewed', {
      organization_profile_id: ORGANIZATION_PROFILE_ID,
    });
  });

  it('filters by status, counts only the matching projects, and shows the no-match state with no clear button', async () => {
    const user = userEvent.setup();
    renderTab();

    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    expect(screen.queryByRole('option', { name: 'Archived' })).toBeNull();
    await user.click(await screen.findByRole('option', { name: 'Dropped' }));

    expect(listInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ statusKinds: ['dropped'] }),
    );
    expect(
      screen.getByRole('heading', { name: en.projects.list.noMatchTitle }),
    ).toBeTruthy();
    expect(
      screen.getByText(en.projects.organization.noMatchDescription),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', {
        name: en.projects.list.clearFilterAction,
      }),
    ).toBeNull();
    expect(screen.getByRole('heading', { name: '0 projects' })).toBeTruthy();

    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    await user.click(
      await screen.findByRole('option', {
        name: en.projects.list.allStatusesOption,
      }),
    );

    expect(listInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ statusKinds: undefined }),
    );
    expect(screen.getByRole('heading', { name: '12 projects' })).toBeTruthy();
  });

  it('tells a visitor that the organization stewards no project', () => {
    listState.isEmpty = true;
    renderTab();

    expect(
      screen.getByText(
        (_, element) =>
          element?.getAttribute('data-slot') === 'empty-description' &&
          element.textContent ===
            'An organization does not steward a project yet.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: en.projects.list.createProjectAction,
      }),
    ).toBeNull();
  });

  it('offers a member who may create in the organization to create a project in it', async () => {
    const user = userEvent.setup();
    listState.isEmpty = true;
    account.organizationUsers = [
      {
        organization: {
          profile: {
            id: ORGANIZATION_PROFILE_ID,
            name: 'An organization',
            avatarImage: null,
          },
        },
        permissions: { profile: { create: true } },
      },
    ];
    renderTab();

    expect(
      screen.getByText(en.projects.organization.stewardEmptyDescription),
    ).toBeTruthy();
    await user.click(
      screen.getByRole('button', {
        name: en.projects.list.createProjectAction,
      }),
    );

    expect(push).toHaveBeenCalledWith(
      `/en/projects/new?steward=${ORGANIZATION_PROFILE_ID}`,
    );
  });
});

describe('OrganizationProjectsHeroLink', () => {
  it('counts the projects of the organization and links to its Projects tab', () => {
    renderHeroLink();

    expect(
      screen.getByRole('link', { name: '12 projects' }).getAttribute('href'),
    ).toBe('/org/an-organization?tab=projects');
  });
});

describe('OrganizationProjectsCard', () => {
  it('shows the three last updated projects and links to the tab', () => {
    renderCard();

    expect(listInput).toHaveBeenCalledWith({
      limit: 3,
      stewardProfileId: ORGANIZATION_PROFILE_ID,
      orderBy: 'lastUpdated',
    });
    expect(
      screen.getByRole('link', { name: project.name }).getAttribute('href'),
    ).toBe('/projects/community-garden');
    expect(screen.getByText(en.projects.list.noUpdatesYet)).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: en.projects.organization.seeAllAction })
        .getAttribute('href'),
    ).toBe('/org/an-organization?tab=projects');
  });

  it('says so when the organization stewards no project', () => {
    listState.isEmpty = true;
    renderCard();

    expect(screen.getByText(en.projects.organization.cardEmpty)).toBeTruthy();
    expect(
      screen.queryByRole('link', {
        name: en.projects.organization.seeAllAction,
      }),
    ).toBeNull();
  });
});
