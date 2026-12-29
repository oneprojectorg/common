// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing';
import type * as React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { DecisionResultsTabs } from '../../decisions/DecisionResultsTabs';
import {
  ProcessProjectsTabPanel,
  ProcessProjectsTabTrigger,
} from './ProcessProjectsTab';

const INSTANCE_ID = '00000000-0000-4000-8000-000000000010';

const { flag, probe, probeOptions, listInput, countInput } = vi.hoisted(() => ({
  flag: { isEnabled: true },
  probe: { itemCount: 0, projectCount: 0 },
  countInput: vi.fn(),
  probeOptions: vi.fn(),
  listInput: vi.fn(),
}));

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: () => flag.isEnabled,
}));

vi.mock('posthog-js/react', () => ({
  usePostHog: () => ({ capture: vi.fn() }),
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/en/decisions/a-decision/current',
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({ projects: { list: { reset: vi.fn() } } }),
    projects: {
      getPhases: {
        useSuspenseQuery: () => [
          {
            phases: ['not_started', 'in_progress', 'complete', 'dropped'].map(
              (kind) => ({ id: kind, label: null, kind }),
            ),
          },
        ],
      },
      getStatusCounts: {
        useSuspenseQuery: () => [{ items: [] }],
      },
      listStewards: {
        useSuspenseInfiniteQuery: () => [
          { pages: [{ items: [], next: null }] },
          {
            fetchNextPage: vi.fn(),
            hasNextPage: false,
            isFetchingNextPage: false,
            isFetchNextPageError: false,
          },
        ],
      },
      listByProposals: {
        useQuery: (input: object, options?: { enabled: boolean }) => {
          countInput(input);
          return {
            data:
              (options?.enabled ?? true)
                ? {
                    items: [],
                    canCreateProjects: false,
                    processProjectCount: probe.projectCount,
                  }
                : undefined,
          };
        },
      },
      list: {
        useQuery: (_input: object, options: { enabled: boolean }) => {
          probeOptions(options);
          return {
            data: options.enabled
              ? { items: Array.from({ length: probe.itemCount }), next: null }
              : undefined,
          };
        },
        useSuspenseInfiniteQuery: (input: object) => {
          listInput(input);
          return [
            { pages: [{ items: [], next: null }] },
            {
              fetchNextPage: vi.fn(),
              hasNextPage: false,
              isFetchingNextPage: false,
              isFetchNextPageError: false,
            },
          ];
        },
      },
    },
  },
}));

vi.mock('@op/hooks', () => ({
  useInfiniteScroll: () => ({ ref: vi.fn(), shouldShowTrigger: false }),
}));

const renderTabs = ({
  isAdmin,
  withProjectsTab = true,
}: {
  isAdmin: boolean;
  withProjectsTab?: boolean;
}) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <DecisionResultsTabs
        showBallotTab={false}
        additionalTabs={
          withProjectsTab ? (
            <ProcessProjectsTabTrigger
              instanceId={INSTANCE_ID}
              isAdmin={isAdmin}
            />
          ) : undefined
        }
      >
        {withProjectsTab ? (
          <ProcessProjectsTabPanel
            instanceId={INSTANCE_ID}
            processName="Neighbourhood budget"
            isAdmin={isAdmin}
          />
        ) : null}
      </DecisionResultsTabs>
    </NextIntlClientProvider>,
    { wrapper: withNuqsTestingAdapter() },
  );

// Base UI numbers its ids per render, so two renders differ only in them.
const withoutGeneratedIds = (markup: string) =>
  markup.replaceAll(/base-ui-[^"\s]+/g, 'base-ui-id');

const projectsTab = () =>
  screen.queryByRole('tab', { name: en.projects.processTab.tabLabel });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  flag.isEnabled = true;
  probe.itemCount = 0;
  probe.projectCount = 0;
});

describe('ProcessProjectsTab', () => {
  // The panel is lazy; loading it first keeps the first test under the wait.
  beforeAll(async () => {
    await import('./ProcessProjectsPanel');
  });

  it('leaves the results tabs as they are while the projects flag is off', () => {
    flag.isEnabled = false;
    const { container: withTab } = renderTabs({ isAdmin: true });
    const markup = withTab.innerHTML;
    cleanup();

    const { container: withoutTab } = renderTabs({
      isAdmin: true,
      withProjectsTab: false,
    });

    expect(withoutGeneratedIds(markup)).toBe(
      withoutGeneratedIds(withoutTab.innerHTML),
    );
    expect(probeOptions).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    );
  });

  it('shows the tab to a process admin before the process has a project, with its empty state', async () => {
    renderTabs({ isAdmin: true });

    await userEvent
      .setup()
      .click(
        screen.getByRole('tab', { name: en.projects.processTab.tabLabel }),
      );

    expect(
      await screen.findByRole('heading', {
        name: en.projects.list.emptyTitle,
      }),
    ).toBeTruthy();
    expect(listInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ processInstanceIds: [INSTANCE_ID] }),
    );
    expect(
      screen.getByRole('button', {
        name: en.projects.processTab.editPhasesAction,
      }),
    ).toBeTruthy();
  });

  it('hides the tab from everyone else while the process has no project', () => {
    renderTabs({ isAdmin: false });

    expect(projectsTab()).toBeNull();
    expect(probeOptions).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true }),
    );
  });

  it('shows the tab to everyone else once the process has a project', () => {
    probe.itemCount = 1;
    renderTabs({ isAdmin: false });

    expect(projectsTab()).toBeTruthy();
  });

  it("shows the number of the process's projects after the tab label", () => {
    probe.itemCount = 1;
    probe.projectCount = 2;
    renderTabs({ isAdmin: false });

    expect(
      screen.getByRole('tab', {
        name: `${en.projects.processTab.tabLabel} 2`,
      }),
    ).toBeTruthy();
    expect(countInput).toHaveBeenCalledWith({
      processInstanceId: INSTANCE_ID,
      proposalIds: [],
    });
  });
});
