// @vitest-environment jsdom
import type { ListedProject, ProjectWithAccess } from '@op/api/encoders';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import {
  type UrlUpdateEvent,
  withNuqsTestingAdapter,
} from 'nuqs/adapters/testing';
import type * as React from 'react';
import { Suspense, useSyncExternalStore } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { editableProject } from '../ProjectPage/projectFixture';
import { ProcessProjectsPanel } from './ProcessProjectsPanel';

const INSTANCE_ID = '00000000-0000-4000-8000-000000000010';
const STEWARD_ID = '00000000-0000-4000-8000-000000000020';
const OTHER_STEWARD_ID = '00000000-0000-4000-8000-000000000021';
const PROCESS_RUNNER_ID = editableProject.stewards[0]?.id;

const {
  capture,
  toast,
  listInput,
  countsInput,
  probe,
  projectStore,
  invalidated,
} = vi.hoisted(() => ({
  capture: vi.fn(),
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
  listInput: vi.fn(),
  countsInput: vi.fn(),
  probe: {
    projectNames: ['First project'],
    /** The projects that have a place, so a pin on the map. */
    locatedNames: [] as string[],
    /** The projects made from two proposals. */
    combinedNames: [] as string[],
    /** The projects whose proposal has a category and an amount. */
    summarizedNames: [] as string[],
    total: 1,
    /** How many projects the status counts call dropped. */
    droppedCount: 0,
  },
  /** The projects `projects.get` serves, by slug; the steward mutations write them like the server. */
  projectStore: {
    projects: new Map<string, ProjectWithAccess>(),
    listeners: new Set<() => void>(),
    /** The organizations the caller may create projects in, so an add is accepted at once. */
    creatableProfileIds: new Set<string>(),
    searchable: [] as Array<{ id: string; name: string }>,
  },
  invalidated: {
    list: vi.fn(),
    listStewards: vi.fn(),
    getStatusCounts: vi.fn(),
    listHistory: vi.fn(),
  },
}));

type StewardsInput = { projectId: string; stewardProfileIds: string[] };
type Stewards = Pick<ProjectWithAccess, 'id' | 'stewards'>;
type MutationOptions = { onSuccess?: (result: Stewards) => void };

const subscribe = (listener: () => void) => {
  projectStore.listeners.add(listener);
  return () => projectStore.listeners.delete(listener);
};

const setProject = (
  slug: string,
  update: (project: ProjectWithAccess) => ProjectWithAccess,
) => {
  const current = projectStore.projects.get(slug);
  if (current) {
    projectStore.projects.set(slug, update(current));
    projectStore.listeners.forEach((listener) => listener());
  }
};

const findProject = (projectId: string) => {
  const project = [...projectStore.projects.values()].find(
    ({ id }) => id === projectId,
  );
  if (!project) {
    throw new Error(`No project ${projectId}`);
  }
  return project;
};

const useStewardsMutation = (
  { onSuccess }: MutationOptions,
  write: (input: StewardsInput) => Stewards,
) => ({
  isPending: false,
  variables: undefined,
  mutate: (input: StewardsInput, options?: MutationOptions) => {
    const result = write(input);
    onSuccess?.(result);
    options?.onSuccess?.(result);
  },
});

vi.mock('@op/sense/Toast', () => ({ toast }));

vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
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

vi.mock('./dynamicProjectsMap', () => ({
  ProjectsMapCanvas: ({
    pins,
    onPinClick,
    ariaLabel,
  }: {
    pins: Array<{ id: string; label: string }>;
    onPinClick: (id: string) => void;
    ariaLabel: string;
  }) => (
    <div role="group" aria-label={ariaLabel}>
      {pins.map((pin) => (
        <button key={pin.id} type="button" onClick={() => onPinClick(pin.id)}>
          {pin.label}
        </button>
      ))}
    </div>
  ),
}));

vi.mock('@op/hooks', () => ({
  useInfiniteScroll: () => ({ ref: vi.fn(), shouldShowTrigger: false }),
  useDebounce: (value: string) => [value],
}));

const pageState = {
  fetchNextPage: vi.fn(),
  hasNextPage: false,
  isFetchingNextPage: false,
  isFetchNextPageError: false,
};

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      projects: {
        get: {
          setData: (
            { slug }: { slug: string },
            update: (project: ProjectWithAccess) => ProjectWithAccess,
          ) => setProject(slug, update),
        },
        list: { invalidate: invalidated.list },
        listStewards: { invalidate: invalidated.listStewards },
        getStatusCounts: { invalidate: invalidated.getStatusCounts },
        listHistory: { invalidate: invalidated.listHistory },
      },
    }),
    decision: {
      getInstance: {
        useQuery: ({ instanceId }: { instanceId: string }) => ({
          data:
            instanceId === INSTANCE_ID
              ? { steward: null, owner: { id: PROCESS_RUNNER_ID } }
              : undefined,
        }),
      },
    },
    profile: {
      search: {
        useQuery: ({ q }: { q: string }) => ({
          data: [
            {
              type: 'org',
              results: projectStore.searchable
                .filter(({ name }) =>
                  name.toLowerCase().includes(q.toLowerCase()),
                )
                .map((organization) => ({
                  ...organization,
                  avatarImage: null,
                })),
            },
          ],
          isFetching: false,
        }),
      },
    },
    projects: {
      get: {
        useQuery: ({ slug }: { slug: string }, { enabled = true } = {}) => {
          const project = useSyncExternalStore(subscribe, () =>
            projectStore.projects.get(slug),
          );
          return { data: enabled ? project : undefined, isPending: !enabled };
        },
        useSuspenseQuery: ({ slug }: { slug: string }) => {
          const project = useSyncExternalStore(subscribe, () =>
            projectStore.projects.get(slug),
          );
          return [project];
        },
      },
      addStewards: {
        useMutation: (options: MutationOptions) =>
          useStewardsMutation(options, ({ projectId, stewardProfileIds }) => {
            const project = findProject(projectId);
            const added = stewardProfileIds.map((id) => ({
              id,
              name:
                projectStore.searchable.find((option) => option.id === id)
                  ?.name ?? id,
              slug: id,
              type: 'org',
              bio: null,
              avatarImage: null,
              acceptedAt: projectStore.creatableProfileIds.has(id)
                ? '2026-12-20T10:00:00.000Z'
                : null,
            }));
            return { id: projectId, stewards: [...project.stewards, ...added] };
          }),
      },
      removeStewards: {
        useMutation: (options: MutationOptions) =>
          useStewardsMutation(options, ({ projectId, stewardProfileIds }) => ({
            id: projectId,
            stewards: findProject(projectId).stewards.filter(
              ({ id }) => !stewardProfileIds.includes(id),
            ),
          })),
      },
      getPhases: {
        useSuspenseQuery: () => [
          {
            phases: [
              { id: 'plan', label: 'Plan', kind: 'not_started', color: null },
              { id: 'build', label: 'Build', kind: 'in_progress', color: null },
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
                ...(probe.droppedCount > 0
                  ? [
                      {
                        status: 'dropped',
                        projectCount: probe.droppedCount,
                        onHoldProjectCount: 0,
                      },
                    ]
                  : []),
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
  location: probe.locatedNames.includes(name)
    ? {
        placeId: `place-${index}`,
        address: `${index} Main Street`,
        lat: 10,
        lng: 20,
      }
    : null,
  stewards: [],
  status: { id: 'build', label: 'Build', kind: 'in_progress', color: null },
  onHold: false,
  statusUpdatedAt: null,
  updateCadence: null,
  nextUpdateDueOn: null,
  isUpdateOverdue: false,
  createdAt: null,
  updatedAt: null,
  lastUpdatedAt: null,
  proposalCount: probe.combinedNames.includes(name) ? 2 : 1,
  amount: probe.summarizedNames.includes(name)
    ? { amount: 22000, currency: 'USD' }
    : null,
  categories: probe.summarizedNames.includes(name) ? ['Parks'] : [],
});

const renderPanel = ({
  isAdmin = false,
  searchParams = '',
  onUrlUpdate,
}: {
  isAdmin?: boolean;
  searchParams?: string;
  onUrlUpdate?: (event: UrlUpdateEvent) => void;
} = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <Suspense>
        <ProcessProjectsPanel
          instanceId={INSTANCE_ID}
          processName="A process"
          isAdmin={isAdmin}
        />
      </Suspense>
    </NextIntlClientProvider>,
    { wrapper: withNuqsTestingAdapter({ searchParams, onUrlUpdate }) },
  );

const t = en.projects.processTab;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  probe.projectNames = ['First project'];
  probe.locatedNames = [];
  probe.combinedNames = [];
  probe.summarizedNames = [];
  probe.total = 1;
  probe.droppedCount = 0;
  projectStore.projects.clear();
  projectStore.creatableProfileIds.clear();
  projectStore.searchable.length = 0;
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
    expect(rollup.textContent).not.toContain('dropped');
  });

  it('counts dropped projects beside on hold, since dropped is not a phase', () => {
    probe.droppedCount = 2;
    renderPanel();
    const rollup = screen.getByRole('group', { name: t.rollupLabel });

    expect(rollup.textContent).toContain('2 dropped');
    expect(
      within(rollup)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['0 Plan', '3 Build', '1 Archived']);
  });

  it('shows how many proposals a combined project was made from under its name, and no line for one proposal', () => {
    probe.projectNames = ['First project', 'Second project'];
    probe.combinedNames = ['Second project'];
    probe.total = 2;
    renderPanel();

    const [, firstRow, secondRow] = screen.getAllByRole('row');
    expect(firstRow?.textContent).not.toContain('proposal');
    expect(secondRow?.textContent).toContain('2 proposals');
  });

  it('shows the category and the amount of the proposal under the name', () => {
    probe.summarizedNames = ['First project'];
    renderPanel();

    const [, firstRow] = screen.getAllByRole('row');
    expect(firstRow?.textContent).toContain('Parks · $22,000');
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
    expect(countsInput).toHaveBeenCalledWith({
      processInstanceIds: [INSTANCE_ID],
      stewardProfileId: OTHER_STEWARD_ID,
    });
    expect(capture).toHaveBeenCalledWith('process_projects_filtered', {
      process_instance_id: INSTANCE_ID,
      filter: 'steward',
      steward_profile_id: OTHER_STEWARD_ID,
    });
  });

  it('lists the next update due first, sorts by the chosen order, and records the change', async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(listInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderBy: 'nextUpdateDue' }),
    );
    await user.click(screen.getByRole('combobox', { name: t.sortLabel }));
    expect(
      (await screen.findAllByRole('option')).map(
        (option) => option.textContent,
      ),
    ).toEqual([
      t.sortNextUpdateOption,
      t.sortLastUpdatedOption,
      t.sortStatusOption,
      t.sortNameOption,
    ]);
    await user.click(screen.getByRole('option', { name: t.sortNameOption }));

    expect(listInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderBy: 'name' }),
    );
    expect(capture).toHaveBeenCalledWith('process_projects_sorted', {
      process_instance_id: INSTANCE_ID,
      order_by: 'name',
    });
  });

  describe('Map view', () => {
    // jsdom does not lay out, so it has no scrollIntoView.
    Element.prototype.scrollIntoView = vi.fn();

    it('switches to the map, hides the sort, puts the view in the URL, and records the change', async () => {
      const onUrlUpdate = vi.fn();
      probe.projectNames = ['First project', 'Second project'];
      probe.locatedNames = ['First project'];
      probe.summarizedNames = ['Second project'];
      probe.total = 2;
      renderPanel({ onUrlUpdate });
      const user = userEvent.setup();

      expect(screen.getByRole('combobox', { name: t.sortLabel })).toBeTruthy();
      await user.click(
        await screen.findByRole('button', { name: t.mapViewOption }),
      );

      expect(onUrlUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({ queryString: '?projectsView=map' }),
      );
      expect(capture).toHaveBeenCalledWith('process_projects_view_changed', {
        process_instance_id: INSTANCE_ID,
        view: 'map',
      });
      expect(screen.queryByRole('combobox', { name: t.sortLabel })).toBe(null);
      const map = screen.getByRole('group', {
        name: 'Map of the projects in A process',
      });
      // A pin for the located project only; both keep a card.
      expect(
        within(map)
          .getAllByRole('button')
          .map((pin) => pin.textContent),
      ).toEqual(['First project']);
      expect(screen.getByText('0 Main Street')).toBeTruthy();
      expect(screen.getByText(t.noLocationSet).parentElement?.textContent).toBe(
        `${t.noLocationSet} · Parks · $22,000`,
      );
      expect(screen.queryByRole('table')).toBe(null);
    });

    it('opens on the map with the project a link focuses', async () => {
      probe.locatedNames = ['First project'];
      renderPanel({ searchParams: '?projectsView=map&project=project-0' });

      const map = await screen.findByRole('group', {
        name: 'Map of the projects in A process',
      });
      const card = screen
        .getAllByRole('button', { name: 'First project' })
        .find((button) => !map.contains(button));

      expect(card?.getAttribute('aria-current')).toBe('true');
    });

    it('selects a card from its pin, and opens a card in the side panel', async () => {
      probe.locatedNames = ['First project'];
      projectStore.projects.set('project-0', {
        ...editableProject,
        slug: 'project-0',
        name: 'First project',
      });
      const onUrlUpdate = vi.fn();
      renderPanel({ searchParams: '?projectsView=map', onUrlUpdate });
      const user = userEvent.setup();
      const map = await screen.findByRole('group', {
        name: 'Map of the projects in A process',
      });
      const card = screen
        .getAllByRole('button', { name: 'First project' })
        .find((button) => !map.contains(button));
      if (!card) {
        throw new Error('No card');
      }

      await user.click(
        within(map).getByRole('button', { name: 'First project' }),
      );
      expect(onUrlUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({
          queryString: '?projectsView=map&project=project-0',
        }),
      );
      expect(card.getAttribute('aria-current')).toBe('true');

      await user.click(card);
      const panel = await screen.findByRole('dialog', {
        name: 'First project',
      });
      expect(
        within(panel)
          .getByRole('link', { name: t.openFullPageAction })
          .getAttribute('href'),
      ).toBe('/projects/project-0');
      expect(capture).toHaveBeenCalledWith('process_project_panel_opened', {
        process_instance_id: INSTANCE_ID,
        project_id: '00000000-0000-4000-8000-000000000100',
      });

      await user.click(within(panel).getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBe(null));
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

  describe('Change stewards', () => {
    const FIRST_PROJECT_SLUG = 'project-0';
    const [gardenClub] = editableProject.stewards;

    const storeProject = (access: ProjectWithAccess['access']) =>
      projectStore.projects.set(FIRST_PROJECT_SLUG, {
        ...editableProject,
        id: makeProject('First project', 0).id,
        processInstanceId: INSTANCE_ID,
        slug: FIRST_PROJECT_SLUG,
        name: 'First project',
        access,
      });

    const openDialog = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(
        screen.getByRole('button', {
          name: t.moreActionsLabel.replace('{name}', 'First project'),
        }),
      );
      await user.click(
        await screen.findByRole('menuitem', { name: t.changeStewardsAction }),
      );
      return screen.findByRole('dialog', { name: t.stewardsDialogTitle });
    };

    const addOrganization = async (
      user: ReturnType<typeof userEvent.setup>,
      name: string,
    ) => {
      await user.type(
        screen.getByLabelText(en.projects.stewards.addLabel),
        name.slice(0, 3),
      );
      await user.click(
        await screen.findByRole('option', { name: new RegExp(name) }),
      );
    };

    it('opens from the row menu for a project the caller may change, and records it', async () => {
      storeProject({
        update: true,
        delete: true,
        admin: true,
        setUpdateCadence: false,
      });
      const user = userEvent.setup();
      renderPanel({ isAdmin: true });

      const dialog = await openDialog(user);

      expect(within(dialog).getByText('First project')).toBeTruthy();
      expect(within(dialog).getByText('Garden Club')).toBeTruthy();
      expect(
        within(dialog).getByText(t.processRunnerStewardStatus),
      ).toBeTruthy();
      expect(capture).toHaveBeenCalledWith('process_project_stewards_opened', {
        process_instance_id: INSTANCE_ID,
        project_id: makeProject('First project', 0).id,
      });

      await user.click(within(dialog).getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('has no entry for a project the caller does not steward, even as a process admin', async () => {
      storeProject({
        update: false,
        delete: false,
        admin: false,
        setUpdateCadence: false,
      });
      const user = userEvent.setup();
      renderPanel({ isAdmin: true });

      await user.click(
        screen.getByRole('button', {
          name: t.moreActionsLabel.replace('{name}', 'First project'),
        }),
      );

      expect(
        await screen.findByRole('menuitem', { name: t.openProjectAction }),
      ).toBeTruthy();
      expect(
        screen.queryByRole('menuitem', { name: t.changeStewardsAction }),
      ).toBeNull();
      expect(
        screen.queryByRole('menuitem', { name: t.postUpdateAction }),
      ).toBeNull();
    });

    it('links Post an update to the composer of a project the caller may post on', async () => {
      storeProject({
        update: true,
        delete: true,
        admin: true,
        setUpdateCadence: false,
      });
      const user = userEvent.setup();
      renderPanel({ isAdmin: true });

      await user.click(
        screen.getByRole('button', {
          name: t.moreActionsLabel.replace('{name}', 'First project'),
        }),
      );

      const postUpdate = await screen.findByRole('menuitem', {
        name: t.postUpdateAction,
      });
      expect(postUpdate.getAttribute('href')).toMatch(
        new RegExp(`/projects/${FIRST_PROJECT_SLUG}#updates$`),
      );
    });

    it('adds an organization the caller may create in at once, asks another, and refreshes the tab', async () => {
      storeProject({
        update: true,
        delete: true,
        admin: true,
        setUpdateCadence: false,
      });
      projectStore.searchable.push(
        { id: 'food-bank-profile', name: 'Food Bank' },
        { id: 'tool-library-profile', name: 'Tool Library' },
      );
      projectStore.creatableProfileIds.add('food-bank-profile');
      const user = userEvent.setup();
      renderPanel({ isAdmin: true });
      const dialog = await openDialog(user);

      await addOrganization(user, 'Food Bank');
      expect(
        await screen.findByText('Food Bank stewards this project now.'),
      ).toBeTruthy();

      await addOrganization(user, 'Tool Library');
      expect(
        await screen.findByText('Tool Library was asked to co-steward.'),
      ).toBeTruthy();
      expect(
        within(dialog).getByText(en.projects.page.stewardPendingStatus),
      ).toBeTruthy();

      expect(invalidated.list).toHaveBeenCalled();
      expect(invalidated.listStewards).toHaveBeenCalled();
      expect(invalidated.getStatusCounts).toHaveBeenCalled();
    });

    it('removes an ask and a steward, but never the last accepted steward', async () => {
      storeProject({
        update: true,
        delete: true,
        admin: true,
        setUpdateCadence: false,
      });
      projectStore.searchable.push({
        id: 'tool-library-profile',
        name: 'Tool Library',
      });
      const user = userEvent.setup();
      renderPanel({ isAdmin: true });
      const dialog = await openDialog(user);

      expect(
        within(dialog).queryByRole('button', {
          name: `Remove ${gardenClub?.name}`,
        }),
      ).toBeNull();

      await addOrganization(user, 'Tool Library');
      await user.click(
        within(dialog).getByRole('button', { name: 'Remove Tool Library' }),
      );

      expect(
        await screen.findByText('Tool Library is no longer a steward.'),
      ).toBeTruthy();
      expect(within(dialog).queryByText('Tool Library')).toBeNull();
      expect(invalidated.list).toHaveBeenCalled();
    });
  });
});
