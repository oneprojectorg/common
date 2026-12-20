// @vitest-environment jsdom
import type { ListedProject } from '@op/api/encoders';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type * as React from 'react';
import { Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { ProcessProjectsPanel } from './ProcessProjectsPanel';

const INSTANCE_ID = '00000000-0000-4000-8000-000000000010';
const STEWARD_ID = '00000000-0000-4000-8000-000000000020';
const OTHER_STEWARD_ID = '00000000-0000-4000-8000-000000000021';

const { capture, listInput, countsInput, probe } = vi.hoisted(() => ({
  capture: vi.fn(),
  listInput: vi.fn(),
  countsInput: vi.fn(),
  probe: {
    projectNames: ['First project'],
    total: 1,
  },
}));

vi.mock('posthog-js', () => ({ default: { capture } }));
vi.mock('posthog-js/react', () => ({ usePostHog: () => ({ capture }) }));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/en/decisions/a-decision/current',
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

vi.mock('@op/hooks', () => ({
  useInfiniteScroll: () => ({ ref: vi.fn(), shouldShowTrigger: false }),
}));

const pageState = {
  fetchNextPage: vi.fn(),
  hasNextPage: false,
  isFetchingNextPage: false,
  isFetchNextPageError: false,
};

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({}),
    projects: {
      getPhases: {
        useSuspenseQuery: () => [
          {
            phases: [
              { id: 'plan', label: 'Plan', kind: 'not_started' },
              { id: 'build', label: 'Build', kind: 'in_progress' },
            ],
          },
        ],
      },
      getStatusCounts: {
        useSuspenseQuery: (input: object) => {
          countsInput(input);
          return [
            {
              items: [
                { status: 'build', projectCount: 3, onHoldProjectCount: 1 },
                { status: 'archived', projectCount: 1, onHoldProjectCount: 0 },
              ],
            },
          ];
        },
      },
      listStewards: {
        useSuspenseInfiniteQuery: () => [
          {
            pages: [
              {
                items: [
                  { id: STEWARD_ID, name: 'Alpha Org' },
                  { id: OTHER_STEWARD_ID, name: 'Bravo Org' },
                ],
                next: null,
              },
            ],
          },
          pageState,
        ],
      },
      list: {
        useSuspenseInfiniteQuery: (input: object) => {
          listInput(input);
          return [
            {
              pages: [
                {
                  items: probe.projectNames.map(makeProject),
                  next: null,
                  total: probe.total,
                },
              ],
            },
            pageState,
          ];
        },
      },
      listByProposals: {
        useQuery: () => ({
          data: { items: [], canCreateProjects: false, processProjectCount: 4 },
        }),
      },
    },
  },
}));

const makeProject = (name: string, index: number): ListedProject => ({
  id: `00000000-0000-4000-8000-00000000010${index}`,
  profileId: `00000000-0000-4000-8000-00000000020${index}`,
  processInstanceId: INSTANCE_ID,
  name,
  slug: `project-${index}`,
  description: null,
  website: null,
  headerImage: null,
  location: null,
  stewards: [],
  status: { id: 'build', label: 'Build', kind: 'in_progress' },
  onHold: false,
  statusUpdatedAt: null,
  createdAt: null,
  updatedAt: null,
  lastUpdatedAt: null,
});

const renderPanel = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <Suspense>
        <ProcessProjectsPanel
          instanceId={INSTANCE_ID}
          processName="A process"
          isAdmin={false}
        />
      </Suspense>
    </NextIntlClientProvider>,
  );

const t = en.projects.processTab;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  probe.projectNames = ['First project'];
  probe.total = 1;
});

describe('ProcessProjectsPanel', () => {
  it('shows how many projects each status has, archived only when some are, and the total on hold', () => {
    renderPanel();
    const rollup = screen.getByRole('group', { name: t.rollupLabel });

    expect(
      within(rollup)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['0 Plan', '3 Build', '1 Archived']);
    expect(rollup.textContent).toContain('1 on hold');
  });

  it('filters the list by the status of a pressed count', async () => {
    renderPanel();

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: '3 Build' }));

    expect(screen.getByRole('button', { name: '3 Build' })).toHaveProperty(
      'ariaPressed',
      'true',
    );
    expect(listInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ statuses: ['build'] }),
    );
  });

  it('filters the list and the counts by a steward, and records the change', async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(
      screen.getByRole('combobox', { name: t.stewardFilterLabel }),
    );
    await user.click(await screen.findByRole('option', { name: 'Bravo Org' }));

    expect(listInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ stewardProfileId: OTHER_STEWARD_ID }),
    );
    expect(countsInput).toHaveBeenLastCalledWith({
      processInstanceIds: [INSTANCE_ID],
      stewardProfileId: OTHER_STEWARD_ID,
    });
    expect(capture).toHaveBeenCalledWith('process_projects_filtered', {
      process_instance_id: INSTANCE_ID,
      filter: 'steward',
      steward_profile_id: OTHER_STEWARD_ID,
    });
  });

  it('lists recently updated first, sorts by the chosen order, and records the change', async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(listInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderBy: 'lastUpdated' }),
    );
    await user.click(screen.getByRole('combobox', { name: t.sortLabel }));
    expect(
      (await screen.findAllByRole('option')).map(
        (option) => option.textContent,
      ),
    ).toEqual([t.sortLastUpdatedOption, t.sortStatusOption, t.sortNameOption]);
    await user.click(screen.getByRole('option', { name: t.sortNameOption }));

    expect(listInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderBy: 'name' }),
    );
    expect(capture).toHaveBeenCalledWith('process_projects_sorted', {
      process_instance_id: INSTANCE_ID,
      order_by: 'name',
    });
  });

  it('keeps the toolbar and says no project matches when the filters hide every one', async () => {
    probe.projectNames = [];
    probe.total = 0;
    renderPanel();

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: '0 Plan' }));

    expect(
      await screen.findByRole('heading', {
        name: en.projects.list.noMatchTitle,
      }),
    ).toBeTruthy();
    expect(screen.getByText(t.noMatchDescription)).toBeTruthy();
    expect(screen.getByText('(0 shown)')).toBeTruthy();
    expect(
      screen.getByRole('combobox', { name: t.stewardFilterLabel }),
    ).toBeTruthy();
  });
});
