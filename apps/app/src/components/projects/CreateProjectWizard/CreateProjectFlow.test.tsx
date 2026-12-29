// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { saveWizardOrigin } from '@/components/decisions/CreateProcessWizard/wizardProgress';

import { CreateProjectFlow } from './CreateProjectFlow';

const {
  create,
  createFromProposals,
  proposalProjects,
  prefill,
  addStewards,
  searchable,
  uploadProjectCover,
  replace,
  push,
  toast,
  capture,
  posthogCapture,
  account,
  processProjects,
  unconverted,
} = vi.hoisted(() => {
  const orNull = <T,>(value: T): T | null => value;

  return {
    processProjects: { count: 0 },
    unconverted: [] as Array<{
      proposalId: string;
      proposalProfileId: string;
      title: string;
      processInstanceId: string;
      processName: string;
      submittedBy: { id: string; name: string; avatarImageName: null } | null;
      voteCount: number | null;
      selectedAt: string;
    }>,
    create: vi.fn(),
    createFromProposals: vi.fn(),
    proposalProjects: {
      items: [] as Array<{
        proposalId: string;
        projectId: string;
        slug: string;
        name: string;
      }>,
      canCreateProjects: true,
    },
    prefill: {
      name: 'Safer crossing',
      description: 'Paint the crossing by the school.',
      location: { lat: 1, lng: 2, address: 'School Street' },
      steward: orNull({
        id: 'city-profile',
        name: 'City Office',
        avatarImage: null,
      }),
      process: { name: 'Neighborhood Budget' },
      followerCount: 12,
      submitterOrganizations: [] as Array<{
        proposalId: string;
        organization: { id: string; name: string; avatarImage: null };
      }>,
      proposal: {
        budget: { amount: 55000, currency: 'USD' },
        categories: ['Education'],
        voteCount: 21,
        submittedBy: orNull({ name: 'Parents Group' }),
      },
    },
    addStewards: vi.fn(),
    searchable: [] as Array<{ id: string; name: string }>,
    uploadProjectCover: vi.fn(),
    replace: vi.fn(),
    push: vi.fn(),
    toast: Object.assign(vi.fn(), {
      error: vi.fn(),
      success: vi.fn(),
      info: vi.fn(),
    }),
    capture: vi.fn(),
    posthogCapture: vi.fn(),
    account: {
      currentProfileId: 'person-profile',
      organizationUsers: [] as Array<{
        organization: {
          profile: { id: string; name: string; avatarImage: null };
        };
        permissions: { profile: { create: boolean } };
      }>,
    },
  };
});

vi.mock('@op/api/client', () => ({
  isTRPCClientError: () => true,
  trpc: {
    // Each query the component builds answers with this test's data for it.
    useSuspenseQueries: (
      build: (queries: { projects: Record<string, () => unknown> }) => unknown,
    ) => [
      build({
        projects: {
          getProposalPrefill: () => prefill,
          listByProposals: () => proposalProjects,
          getPhases: () => ({
            phases: ['not_started', 'in_progress', 'complete', 'dropped'].map(
              (kind) => ({ id: kind, label: null, kind }),
            ),
          }),
          list: () => ({
            items: Array.from({ length: processProjects.count }),
            next: null,
          }),
        },
      }),
    ],
    projects: {
      listUnconvertedProposals: {
        useSuspenseInfiniteQuery: ({ query }: { query?: string }) => [
          {
            pages: [
              {
                items: unconverted.filter(
                  ({ title, submittedBy }) =>
                    !query ||
                    `${title} ${submittedBy?.name ?? ''}`
                      .toLowerCase()
                      .includes(query.toLowerCase()),
                ),
                next: null,
              },
            ],
          },
          {
            fetchNextPage: vi.fn(),
            hasNextPage: false,
            isFetchingNextPage: false,
            isFetchNextPageError: false,
          },
        ],
      },
      getProposalPrefill: { useSuspenseQuery: () => [prefill] },
    },
    useUtils: () => ({
      projects: { invalidate: vi.fn() },
      client: {
        projects: {
          create: { mutate: create },
          createFromProposals: { mutate: createFromProposals },
          addStewards: { mutate: addStewards },
        },
      },
    }),
    profile: {
      search: {
        useQuery: ({ q }: { q: string }) => ({
          data: [
            {
              type: 'org',
              results: searchable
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
    taxonomy: {
      getGeoNames: {
        useQuery: () => ({ data: undefined, isFetching: false }),
      },
    },
  },
}));

vi.mock('./uploadProjectCover', () => ({ uploadProjectCover }));

vi.mock('@op/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@op/hooks')>()),
  useInfiniteScroll: () => ({ ref: vi.fn(), shouldShowTrigger: false }),
}));

vi.mock('@/utils/UserProvider', () => ({
  useRequiredUser: () => ({ user: account }),
}));

vi.mock('posthog-js', () => ({ default: { capture: posthogCapture } }));

vi.mock('posthog-js/react', () => ({ usePostHog: () => ({ capture }) }));

vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@op/sense/Toast', () => ({ toast }));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => '/en/projects/new',
}));

const organizationUser = ({
  id,
  name,
  canCreate = true,
}: {
  id: string;
  name: string;
  canCreate?: boolean;
}) => ({
  organization: { profile: { id, name, avatarImage: null } },
  permissions: { profile: { create: canCreate } },
});

const project = {
  id: 'project-1',
  profileId: 'project-profile-1',
  slug: 'community-garden',
  stewards: [
    {
      id: 'garden-club-profile',
      name: 'Garden Club',
      acceptedAt: '2026-01-01T00:00:00Z',
    },
  ],
};

const renderFlow = (props: ComponentProps<typeof CreateProjectFlow> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={en}>
        <CreateProjectFlow {...props} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );

const renderAtDetails = async ({
  name = 'Community garden',
  stewardProfileId,
}: { name?: string; stewardProfileId?: string } = {}) => {
  renderFlow({ stewardProfileId });

  await userEvent.click(screen.getByRole('radio', { name: /From scratch/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  if (name) {
    await userEvent.type(screen.getByLabelText('Name'), name);
  }
};

const createButton = () =>
  screen.getByRole('button', { name: 'Create project' });

const addOrganization = async (name: string) => {
  await userEvent.click(
    screen.getByRole('button', { name: 'Add an organization' }),
  );
  await userEvent.type(
    screen.getByRole('combobox', { name: 'Search organizations' }),
    name.slice(0, 4),
  );
  await userEvent.click(
    await screen.findByRole('option', { name: new RegExp(name) }),
  );
};

describe('CreateProjectFlow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    // jsdom has no object URLs; the cover preview needs one.
    URL.createObjectURL = vi.fn(() => 'blob:cover');
    URL.revokeObjectURL = vi.fn();
    account.currentProfileId = 'person-profile';
    prefill.steward = {
      id: 'city-profile',
      name: 'City Office',
      avatarImage: null,
    };
    prefill.followerCount = 12;
    prefill.submitterOrganizations = [];
    account.organizationUsers = [
      organizationUser({ id: 'garden-club-profile', name: 'Garden Club' }),
    ];
    searchable.splice(
      0,
      searchable.length,
      { id: 'garden-club-profile', name: 'Garden Club' },
      { id: 'tool-library-profile', name: 'Tool Library' },
      { id: 'member-only-profile', name: 'Member Only' },
      { id: 'food-bank-profile', name: 'Food Bank' },
    );
  });

  afterEach(cleanup);

  it('creates the project and opens its page', async () => {
    create.mockResolvedValue(project);
    await renderAtDetails();

    await userEvent.click(createButton());

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('/en/projects/community-garden'),
    );
    expect(create).toHaveBeenCalledWith({
      stewardProfileIds: ['garden-club-profile'],
      name: 'Community garden',
      description: undefined,
      website: undefined,
      location: undefined,
      updateCadence: { kind: 'interval', months: 3 },
    });
    expect(uploadProjectCover).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Project created', {
      description: expect.anything(),
    });
    const [, options] = toast.success.mock.lastCall ?? [];
    render(<p data-testid="description">{options?.description}</p>);
    expect(screen.getByTestId('description').textContent).toBe(
      'Stewarded by Garden Club. The page says it did not come from a decision process.',
    );
  });

  it('opens on the prefilled details of a selected proposal and makes the project from it', async () => {
    createFromProposals.mockResolvedValue({ items: [project] });
    renderFlow({
      proposalSource: {
        processInstanceId: 'instance-1',
        proposalId: 'proposal-1',
      },
    });

    expect(
      screen.getByRole('heading', { name: 'Set up the project' }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Everything below comes from the proposal. Create it as it stands, or change what you want. The 12 people who followed the proposal will follow the project.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === 'SPAN' &&
          element.textContent ===
            '$55,000 · Education · 21 votes · Submitted by Parents Group',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Paint the crossing by the school.')).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(screen.getByText('City Office')).toBeTruthy();
    expect(
      screen.getByText('Steward. Runs \u2068Neighborhood Budget\u2069.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(posthogCapture).toHaveBeenCalledWith('project_create_started', {
      source: 'proposal',
      process_instance_id: 'instance-1',
    });

    await userEvent.click(screen.getByRole('button', { name: 'Edit details' }));

    expect(posthogCapture).toHaveBeenCalledWith(
      'project_create_details_opened',
      { process_instance_id: 'instance-1' },
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
    expect(screen.queryByRole('button', { name: 'Edit details' })).toBeNull();
    expect(
      screen.getByLabelText<HTMLTextAreaElement>('Description').value,
    ).toBe('Paint the crossing by the school.');

    await userEvent.clear(screen.getByLabelText('Name'));
    await userEvent.type(screen.getByLabelText('Name'), 'Crossing');
    await userEvent.click(createButton());

    await waitFor(() =>
      expect(createFromProposals).toHaveBeenCalledWith({
        processInstanceId: 'instance-1',
        stewardProfileIds: ['city-profile'],
        updateCadence: { kind: 'interval', months: 3 },
        projects: [
          {
            proposalIds: ['proposal-1'],
            name: 'Crossing',
            description: 'Paint the crossing by the school.',
            website: undefined,
            location: { lat: 1, lng: 2, address: 'School Street' },
          },
        ],
      }),
    );
    expect(create).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Project created', {
      description: 'It keeps its proposal history.',
    });
  });

  it('goes back to the results page after a create from a card, with Open project in the toast', async () => {
    createFromProposals.mockResolvedValue({ items: [project] });
    saveWizardOrigin('/decisions/budget?tab=selected');
    renderFlow({
      proposalSource: {
        processInstanceId: 'instance-1',
        proposalId: 'proposal-1',
      },
    });

    await userEvent.click(createButton());

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('/en/decisions/budget?tab=selected'),
    );
    expect(toast.success).toHaveBeenCalledWith('Project created', {
      description: 'It keeps its proposal history.',
      action: { label: 'Open project', onClick: expect.any(Function) },
    });
    toast.success.mock.lastCall?.[1]?.action?.onClick();
    expect(push).toHaveBeenCalledWith('/en/projects/community-garden');
  });

  it('leaves the followers sentence out when nobody followed the proposal, and reads naturally for one', () => {
    prefill.followerCount = 0;
    const { unmount } = renderFlow({
      proposalSource: {
        processInstanceId: 'instance-1',
        proposalId: 'proposal-1',
      },
    });

    expect(
      screen.getByText(
        'Everything below comes from the proposal. Create it as it stands, or change what you want.',
      ),
    ).toBeTruthy();

    unmount();
    prefill.followerCount = 1;
    renderFlow({
      proposalSource: {
        processInstanceId: 'instance-1',
        proposalId: 'proposal-1',
      },
    });

    expect(
      screen.getByText(
        /The 1 person who followed the proposal will follow the project/,
      ),
    ).toBeTruthy();
  });

  it('lets the person pick the stewards when a person runs the process', async () => {
    prefill.steward = null;
    account.organizationUsers = [
      organizationUser({ id: 'garden-club-profile', name: 'Garden Club' }),
      organizationUser({ id: 'tool-library-profile', name: 'Tool Library' }),
    ];
    createFromProposals.mockResolvedValue({ items: [project] });
    renderFlow({
      proposalSource: {
        processInstanceId: 'instance-1',
        proposalId: 'proposal-1',
      },
    });

    expect(screen.queryByText(/Runs/)).toBeNull();
    expect(screen.getByText('Garden Club')).toBeTruthy();
    expect(screen.getByText('Steward. Your organization.')).toBeTruthy();

    await addOrganization('Tool Library');
    await userEvent.click(createButton());

    await waitFor(() =>
      expect(createFromProposals).toHaveBeenCalledWith(
        expect.objectContaining({
          processInstanceId: 'instance-1',
          stewardProfileIds: ['garden-club-profile', 'tool-library-profile'],
        }),
      ),
    );
  });

  it('sends the organization that runs the process as the steward', async () => {
    createFromProposals.mockResolvedValue({ items: [project] });
    renderFlow({
      proposalSource: {
        processInstanceId: 'instance-1',
        proposalId: 'proposal-1',
      },
    });

    await userEvent.click(createButton());

    await waitFor(() => expect(createFromProposals).toHaveBeenCalled());
    expect(createFromProposals.mock.lastCall?.[0]?.stewardProfileIds).toEqual([
      'city-profile',
    ]);
  });

  it('suggests the organization that submitted the proposal, and asks it only once the person adds it', async () => {
    prefill.submitterOrganizations = [
      {
        proposalId: 'proposal-1',
        organization: {
          id: 'food-bank-profile',
          name: 'Food Bank',
          avatarImage: null,
        },
      },
    ];
    createFromProposals.mockResolvedValue({
      items: [
        {
          ...project,
          stewards: [
            {
              id: 'city-profile',
              name: 'City Office',
              acceptedAt: '2026-01-01T00:00:00Z',
            },
            { id: 'food-bank-profile', name: 'Food Bank', acceptedAt: null },
          ],
        },
      ],
    });
    renderFlow({
      proposalSource: {
        processInstanceId: 'instance-1',
        proposalId: 'proposal-1',
      },
    });

    expect(
      screen.getByText('Suggested. It submitted the proposal.'),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole('button', { name: 'Add Food Bank as a co-steward' }),
    );

    expect(
      screen.queryByRole('button', { name: 'Add Food Bank as a co-steward' }),
    ).toBeNull();
    expect(screen.getByText('Asked to co-steward.')).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Remove Food Bank' }),
    );
    expect(posthogCapture).toHaveBeenCalledWith(
      'project_create_steward_added',
      { steward_profile_id: 'food-bank-profile', is_suggestion: true },
    );

    await userEvent.click(createButton());

    await waitFor(() =>
      expect(createFromProposals).toHaveBeenCalledWith(
        expect.objectContaining({
          stewardProfileIds: ['city-profile', 'food-bank-profile'],
        }),
      ),
    );
    expect(addStewards).not.toHaveBeenCalled();
    const [, options] = toast.success.mock.lastCall ?? [];
    render(<p data-testid="description">{options?.description}</p>);
    expect(screen.getByTestId('description').textContent).toBe(
      'It keeps its proposal history. Food Bank was asked to co-steward.',
    );
  });

  it('sends no suggested organization the person did not add', async () => {
    prefill.submitterOrganizations = [
      {
        proposalId: 'proposal-1',
        organization: {
          id: 'food-bank-profile',
          name: 'Food Bank',
          avatarImage: null,
        },
      },
    ];
    createFromProposals.mockResolvedValue({ items: [project] });
    renderFlow({
      proposalSource: {
        processInstanceId: 'instance-1',
        proposalId: 'proposal-1',
      },
    });

    await userEvent.click(createButton());

    await waitFor(() => expect(createFromProposals).toHaveBeenCalled());
    expect(createFromProposals.mock.lastCall?.[0]?.stewardProfileIds).toEqual([
      'city-profile',
    ]);
  });

  it('suggests no organization that already stewards the project', () => {
    prefill.submitterOrganizations = [
      {
        proposalId: 'proposal-1',
        organization: {
          id: 'city-profile',
          name: 'City Office',
          avatarImage: null,
        },
      },
    ];
    renderFlow({
      proposalSource: {
        processInstanceId: 'instance-1',
        proposalId: 'proposal-1',
      },
    });

    expect(
      screen.queryByText('Suggested. It submitted the proposal.'),
    ).toBeNull();
  });

  it('creates from the closed card as it stands', async () => {
    createFromProposals.mockResolvedValue({ items: [project] });
    renderFlow({
      proposalSource: {
        processInstanceId: 'instance-1',
        proposalId: 'proposal-1',
      },
    });

    await userEvent.click(createButton());

    await waitFor(() =>
      expect(createFromProposals).toHaveBeenCalledWith(
        expect.objectContaining({
          projects: [expect.objectContaining({ name: 'Safer crossing' })],
        }),
      ),
    );
  });

  it('shows that a proposal already in a project cannot become one', () => {
    proposalProjects.items = [
      {
        proposalId: 'proposal-1',
        projectId: 'project-1',
        slug: 'crossing',
        name: 'Crossing',
      },
    ];
    renderFlow({
      proposalSource: {
        processInstanceId: 'instance-1',
        proposalId: 'proposal-1',
      },
    });
    proposalProjects.items = [];

    expect(
      screen.getByRole('heading', {
        name: 'This proposal cannot become a project',
      }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create project' })).toBeNull();
  });

  it.each([
    [0, true],
    [1, false],
  ])(
    'shows the Phases group with Change while the process has %i projects: %j',
    (count, isShown) => {
      processProjects.count = count;
      renderFlow({
        proposalSource: {
          processInstanceId: 'instance-1',
          proposalId: 'proposal-1',
        },
      });

      const group = screen.queryByRole('region', { name: 'Phases' });
      expect(Boolean(group)).toBe(isShown);
      if (group) {
        expect(
          within(group)
            .getAllByRole('listitem')
            .map((item) => item.textContent),
        ).toEqual(['Not started', 'In progress', 'Complete', 'Dropped']);
        expect(
          within(group).getByRole('button', { name: 'Change' }),
        ).toBeTruthy();
      }
      processProjects.count = 0;
    },
  );

  it('leaves a part of the detail line out when the proposal has no data for it', () => {
    const { submittedBy } = prefill.proposal;
    prefill.proposal.submittedBy = null;
    renderFlow({
      proposalSource: {
        processInstanceId: 'instance-1',
        proposalId: 'proposal-1',
      },
    });
    prefill.proposal.submittedBy = submittedBy;

    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === 'SPAN' &&
          element.textContent === '$55,000 · Education · 21 votes',
      ),
    ).toBeTruthy();
  });

  it('stewards the project with the current profile when it is an organization', async () => {
    account.organizationUsers = [
      organizationUser({ id: 'garden-club-profile', name: 'Garden Club' }),
      organizationUser({ id: 'tool-library-profile', name: 'Tool Library' }),
    ];
    account.currentProfileId = 'tool-library-profile';
    create.mockResolvedValue(project);
    await renderAtDetails();

    expect(screen.getByText('Tool Library')).toBeTruthy();
    expect(screen.getByText('Steward. Your organization.')).toBeTruthy();

    await userEvent.click(createButton());

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          stewardProfileIds: ['tool-library-profile'],
        }),
      ),
    );
  });

  it('stewards the project with the organization it was opened for, unless the person may not create in it', async () => {
    account.organizationUsers = [
      organizationUser({ id: 'garden-club-profile', name: 'Garden Club' }),
      organizationUser({ id: 'tool-library-profile', name: 'Tool Library' }),
      organizationUser({
        id: 'member-only-profile',
        name: 'Member Only',
        canCreate: false,
      }),
    ];
    account.currentProfileId = 'garden-club-profile';
    create.mockResolvedValue(project);
    await renderAtDetails({ stewardProfileId: 'tool-library-profile' });

    expect(screen.getByText('Tool Library')).toBeTruthy();
    expect(screen.queryByText('Garden Club')).toBeNull();

    cleanup();
    await renderAtDetails({ stewardProfileId: 'member-only-profile' });

    expect(screen.getByText('Garden Club')).toBeTruthy();
    expect(screen.queryByText('Member Only')).toBeNull();
  });

  it('stewards the project with the first organization the person may create in', async () => {
    account.organizationUsers = [
      organizationUser({
        id: 'member-only-profile',
        name: 'Member Only',
        canCreate: false,
      }),
      organizationUser({ id: 'garden-club-profile', name: 'Garden Club' }),
    ];
    await renderAtDetails();

    expect(screen.getByText('Garden Club')).toBeTruthy();
    expect(screen.queryByText('Member Only')).toBeNull();
  });

  it('lets the person add and remove organizations they may create in', async () => {
    account.organizationUsers = [
      organizationUser({ id: 'garden-club-profile', name: 'Garden Club' }),
      organizationUser({ id: 'tool-library-profile', name: 'Tool Library' }),
    ];
    create.mockResolvedValue(project);
    await renderAtDetails();

    await addOrganization('Tool Library');
    await userEvent.click(
      screen.getByRole('button', { name: 'Remove Garden Club' }),
    );
    expect(
      screen.queryByRole('button', { name: 'Remove Tool Library' }),
    ).toBeNull();
    await userEvent.click(createButton());

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          stewardProfileIds: ['tool-library-profile'],
        }),
      ),
    );
    expect(posthogCapture).toHaveBeenCalledWith(
      'project_create_steward_added',
      { steward_profile_id: 'tool-library-profile', is_suggestion: false },
    );
    expect(posthogCapture).toHaveBeenCalledWith(
      'project_create_steward_removed',
      { steward_profile_id: 'garden-club-profile' },
    );
  });

  it('sends every organization the person added', async () => {
    account.organizationUsers = [
      organizationUser({ id: 'garden-club-profile', name: 'Garden Club' }),
      organizationUser({ id: 'tool-library-profile', name: 'Tool Library' }),
    ];
    create.mockResolvedValue(project);
    await renderAtDetails();

    await addOrganization('Tool Library');
    await userEvent.click(createButton());

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          stewardProfileIds: ['garden-club-profile', 'tool-library-profile'],
        }),
      ),
    );
  });

  it('falls back to the default organization when the chosen one is gone', async () => {
    account.organizationUsers = [
      organizationUser({ id: 'garden-club-profile', name: 'Garden Club' }),
      organizationUser({ id: 'tool-library-profile', name: 'Tool Library' }),
    ];
    create.mockResolvedValue(project);
    const { rerender } = renderFlow();
    await userEvent.click(screen.getByRole('radio', { name: /From scratch/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Community garden');
    await addOrganization('Tool Library');
    await userEvent.click(
      screen.getByRole('button', { name: 'Remove Garden Club' }),
    );

    account.organizationUsers = [
      organizationUser({ id: 'garden-club-profile', name: 'Garden Club' }),
    ];
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={en}>
          <CreateProjectFlow />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByText('Garden Club')).toBeTruthy();
    expect(screen.queryByText('Tool Library')).toBeNull();
    await userEvent.click(createButton());
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          stewardProfileIds: ['garden-club-profile'],
        }),
      ),
    );
  });

  it('asks an organization the person may not create in once the project exists', async () => {
    create.mockResolvedValue(project);
    addStewards.mockResolvedValue({
      id: project.id,
      stewards: [
        { id: 'garden-club-profile', name: 'Garden Club' },
        { id: 'food-bank-profile', name: 'Food Bank' },
      ],
    });
    await renderAtDetails();

    await addOrganization('Food Bank');
    expect(screen.getByText('Asked to co-steward.')).toBeTruthy();
    await userEvent.click(createButton());

    await waitFor(() =>
      expect(addStewards).toHaveBeenCalledWith({
        projectId: project.id,
        stewardProfileIds: ['food-bank-profile'],
      }),
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ stewardProfileIds: ['garden-club-profile'] }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const [, options] = toast.success.mock.lastCall ?? [];
    render(<p data-testid="description">{options?.description}</p>);
    expect(screen.getByTestId('description').textContent).toBe(
      'Stewarded by Garden Club. The page says it did not come from a decision process. Food Bank was asked to co-steward.',
    );
  });

  it('still opens the new project when asking the other organizations fails', async () => {
    create.mockResolvedValue(project);
    addStewards.mockRejectedValue(new Error('network'));
    await renderAtDetails();

    await addOrganization('Food Bank');
    await userEvent.click(createButton());

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('/en/projects/community-garden'),
    );
    const [, options] = toast.success.mock.lastCall ?? [];
    render(<p data-testid="description">{options?.description}</p>);
    expect(screen.getByTestId('description').textContent).toContain(
      'The other organizations were not asked.',
    );
  });

  it('explains that organizations steward projects when the person may create in none', async () => {
    account.organizationUsers = [
      organizationUser({
        id: 'member-only-profile',
        name: 'Member Only',
        canCreate: false,
      }),
    ];
    renderFlow();

    expect(
      screen.getByRole('heading', {
        name: 'Projects are stewarded by organizations.',
      }),
    ).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(posthogCapture).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole('button', { name: 'Go to Projects' }),
    );

    expect(push).toHaveBeenCalledWith('/en/projects');
  });

  it('says so when the server refuses the organization', async () => {
    create.mockRejectedValue(
      Object.assign(new Error('Unauthorized'), { data: { httpStatus: 403 } }),
    );
    await renderAtDetails();

    await userEvent.click(createButton());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'You cannot create projects for this organization. Ask one of its admins.',
      ),
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it('sends one create when the button is pressed twice', async () => {
    create.mockReturnValue(new Promise(() => {}));
    await renderAtDetails();

    const button = createButton();
    await userEvent.click(button);
    await userEvent.click(button);

    expect(create).toHaveBeenCalledTimes(1);
  });

  it('keeps the form filled when the create fails', async () => {
    create.mockRejectedValue(new Error('boom'));
    await renderAtDetails();

    await userEvent.click(createButton());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'The project could not be created. Try again.',
      ),
    );
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe(
      'Community garden',
    );
    await waitFor(() =>
      expect(createButton().hasAttribute('disabled')).toBe(false),
    );
    await waitFor(() => expect(document.activeElement).toBe(createButton()));
  });

  it('disables Create project while the name is empty', async () => {
    await renderAtDetails({ name: '' });

    expect(createButton().hasAttribute('disabled')).toBe(true);

    await userEvent.type(screen.getByLabelText('Name'), 'Garden');

    expect(createButton().hasAttribute('disabled')).toBe(false);
  });

  it('focuses the name when step 2 opens', async () => {
    await renderAtDetails({ name: '' });

    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
  });

  it('asks for a name on Enter when it is empty', async () => {
    await renderAtDetails({ name: '' });

    await userEvent.type(screen.getByLabelText('Link'), '{Enter}');

    expect(toast.error).toHaveBeenCalledWith('Give the project a name.');
    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it('asks to pick a source on Enter when none is picked', async () => {
    renderFlow();

    const [firstOption] = screen.getAllByRole('radio');
    if (!firstOption) {
      throw new Error('No source option');
    }
    firstOption.focus();
    await userEvent.keyboard('{Enter}');

    expect(toast.error).toHaveBeenCalledWith('Pick one to continue.');
    expect(screen.queryByLabelText('Name')).toBeNull();
  });

  it('exits to the Projects list on Escape and tracks it once', async () => {
    renderFlow();

    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Exit' }));

    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/en/projects');
    // Nothing started: the person left before choosing a source.
    expect(posthogCapture).toHaveBeenCalledTimes(1);
    expect(posthogCapture).toHaveBeenLastCalledWith('project_create_exited', {
      step: 'source',
    });
  });

  it('exits to the page the wizard was opened from', async () => {
    saveWizardOrigin('/org/acme');
    await renderAtDetails();

    await userEvent.click(screen.getByRole('button', { name: 'Exit' }));

    expect(push).toHaveBeenCalledWith('/en/org/acme');
    expect(posthogCapture).toHaveBeenLastCalledWith('project_create_exited', {
      step: 'details',
    });
  });

  it('names the source choices by the step question, on step 1 of 3', () => {
    renderFlow();

    expect(
      screen.getByRole('radiogroup', {
        name: 'Where does this project come from?',
      }),
    ).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuetext')).toBe(
      'Step 1 of 3',
    );
  });

  it('clears the organization search on Escape before it exits', async () => {
    await renderAtDetails();

    await userEvent.click(
      screen.getByRole('button', { name: 'Add an organization' }),
    );
    const search = screen.getByRole('combobox', {
      name: 'Search organizations',
    });
    await userEvent.type(search, 'zzqx');
    await userEvent.keyboard('{Escape}');

    expect(search).toHaveProperty('value', '');
    expect(push).not.toHaveBeenCalled();
  });

  it('clears the location search on Escape before it exits', async () => {
    await renderAtDetails();

    const search = screen.getByRole('combobox', { name: 'Location' });
    await userEvent.type(search, 'Main');
    await userEvent.keyboard('{Escape}');

    expect(push).not.toHaveBeenCalled();
  });

  it('does not create the project on Enter in the location search', async () => {
    create.mockResolvedValue(project);
    await renderAtDetails();

    await userEvent.type(
      screen.getByRole('combobox', { name: 'Location' }),
      'Main Street{Enter}',
    );

    expect(create).not.toHaveBeenCalled();
  });

  it('opens the project page when only the cover photo fails', async () => {
    create.mockResolvedValue(project);
    uploadProjectCover.mockRejectedValue(new Error('upload failed'));
    await renderAtDetails();

    const fileInput =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!fileInput) {
      throw new Error('No cover file input');
    }
    await userEvent.upload(
      fileInput,
      new File(['image'], 'cover.png', { type: 'image/png' }),
    );
    await userEvent.click(createButton());

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('/en/projects/community-garden'),
    );
    expect(uploadProjectCover).toHaveBeenCalledWith(
      expect.objectContaining({ profileId: 'project-profile-1' }),
    );
    expect(toast.success).toHaveBeenCalledWith('Project created', {
      description:
        'The cover photo was not saved. You can add it on the project page.',
    });
  });

  it('offers Add a photo with no cover, then Change photo and Remove', async () => {
    await renderAtDetails();

    expect(screen.getByRole('button', { name: /Add a photo/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change photo' })).toBeNull();

    const fileInput =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!fileInput) {
      throw new Error('No cover file input');
    }
    await userEvent.upload(
      fileInput,
      new File(['image'], 'cover.png', { type: 'image/png' }),
    );

    expect(screen.getByRole('button', { name: 'Change photo' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add a photo/ })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(screen.getByRole('button', { name: /Add a photo/ })).toBeTruthy();
  });

  it('starts a project from scratch once the person continues with it', async () => {
    renderFlow();

    expect(posthogCapture).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('radio', { name: /From scratch/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(posthogCapture).toHaveBeenCalledTimes(1);
    expect(posthogCapture).toHaveBeenCalledWith('project_create_started', {
      source: 'scratch',
      process_instance_id: undefined,
    });
  });

  describe('from a selected proposal picked in the wizard', () => {
    beforeEach(() => {
      unconverted.splice(
        0,
        unconverted.length,
        unconvertedProposal({
          proposalId: 'proposal-1',
          title: 'Safer crossing',
          submitter: 'Parents Group',
        }),
        unconvertedProposal({
          proposalId: 'proposal-2',
          title: 'Shade trees',
          submitter: 'Green Street',
        }),
      );
    });

    const openPicker = async () => {
      renderFlow();
      await userEvent.click(
        screen.getByRole('radio', { name: /A selected proposal/ }),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    };

    it('lists the selected proposals with their process, votes and submitter', async () => {
      await openPicker();

      expect(
        screen.getByRole('heading', { name: 'Which proposal?' }),
      ).toBeTruthy();
      expect(
        screen.getByRole('progressbar').getAttribute('aria-valuetext'),
      ).toBe('Step 2 of 3');
      expect(
        screen.getByRole('searchbox', {
          name: 'Search by title or who submitted it',
        }),
      ).toBeTruthy();
      expect(screen.getByText('2 proposals shown')).toBeTruthy();
      expect(
        screen.getByText(
          (_, element) =>
            element?.tagName === 'P' &&
            element.textContent ===
              'Neighborhood Budget · 21 votes · Submitted by Parents Group',
        ),
      ).toBeTruthy();
      expect(
        screen.getByRole('button', { name: 'Pick Shade trees' }),
      ).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    });

    it('finds a proposal by a word, and says when none matches', async () => {
      await openPicker();
      const search = screen.getByRole('searchbox', {
        name: 'Search by title or who submitted it',
      });

      await userEvent.type(search, 'green');

      expect(await screen.findByText('1 proposal shown')).toBeTruthy();
      expect(
        screen.queryByRole('button', { name: 'Pick Safer crossing' }),
      ).toBeNull();

      await userEvent.clear(search);
      await userEvent.type(search, 'library');

      expect(
        await screen.findByRole('heading', { name: 'No proposals match' }),
      ).toBeTruthy();
      expect(
        screen.getByText('Try another word, or start from scratch.'),
      ).toBeTruthy();

      await userEvent.keyboard('{Escape}');

      expect(search).toHaveProperty('value', '');
      expect(push).not.toHaveBeenCalled();
    });

    it('says so when there is no selected proposal to turn into a project', async () => {
      unconverted.splice(0, unconverted.length);
      await openPicker();

      expect(
        screen.getByRole('heading', {
          name: 'No selected proposals to turn into projects',
        }),
      ).toBeTruthy();
      expect(screen.getByText('No proposals shown')).toBeTruthy();
    });

    it('shows the picked proposal with its history, and Change picks another', async () => {
      await openPicker();

      await userEvent.click(
        screen.getByRole('button', { name: 'Pick Safer crossing' }),
      );

      expect(screen.getAllByText('Safer crossing')).toHaveLength(2);
      expect(
        screen.getByText(
          (_, element) =>
            element?.tagName === 'P' &&
            element.textContent ===
              '$55,000 · Education · 21 votes · Submitted by Parents Group',
        ),
      ).toBeTruthy();
      expect(
        screen.getByRole('heading', { name: 'History that comes with it' }),
      ).toBeTruthy();
      expect(
        screen.getByText(
          (_, element) =>
            element?.tagName === 'P' &&
            element.textContent ===
              'Submitted as an idea by Parents Group, selected with 21 votes',
        ),
      ).toBeTruthy();

      await userEvent.click(
        screen.getByRole('button', { name: 'Pick another proposal' }),
      );

      expect(
        screen.getByRole('button', { name: 'Pick Shade trees' }),
      ).toBeTruthy();
    });

    it('suggests the organization that submitted the picked proposal', async () => {
      prefill.submitterOrganizations = [
        {
          proposalId: 'proposal-1',
          organization: {
            id: 'food-bank-profile',
            name: 'Food Bank',
            avatarImage: null,
          },
        },
      ];
      await openPicker();
      await userEvent.click(
        screen.getByRole('button', { name: 'Pick Safer crossing' }),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

      expect(
        screen.getByRole('button', { name: 'Add Food Bank as a co-steward' }),
      ).toBeTruthy();
    });

    it('hands the picked proposal to the flow of a selected proposal and makes the project from it', async () => {
      createFromProposals.mockResolvedValue({ items: [project] });
      await openPicker();
      await userEvent.click(
        screen.getByRole('button', { name: 'Pick Safer crossing' }),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

      expect(
        screen.getByRole('heading', { name: 'Set up the project' }),
      ).toBeTruthy();
      expect(
        screen.getByText(
          'Everything below comes from the proposal. Create it as it stands, or change what you want. The 12 people who followed the proposal will follow the project.',
        ),
      ).toBeTruthy();
      expect(
        screen.getByText('Steward. Runs \u2068Neighborhood Budget\u2069.'),
      ).toBeTruthy();
      expect(
        screen.getByRole('progressbar').getAttribute('aria-valuetext'),
      ).toBe('Step 3 of 3');
      expect(posthogCapture).toHaveBeenCalledTimes(1);
      expect(posthogCapture).toHaveBeenCalledWith('project_create_started', {
        source: 'proposal',
        process_instance_id: 'instance-1',
      });

      await userEvent.click(createButton());

      await waitFor(() =>
        expect(createFromProposals).toHaveBeenCalledWith({
          processInstanceId: 'instance-1',
          stewardProfileIds: ['city-profile'],
          updateCadence: { kind: 'interval', months: 3 },
          projects: [
            {
              proposalIds: ['proposal-1'],
              name: 'Safer crossing',
              description: 'Paint the crossing by the school.',
              website: undefined,
              location: { lat: 1, lng: 2, address: 'School Street' },
            },
          ],
        }),
      );
      expect(replace).toHaveBeenCalledWith('/en/projects/community-garden');
      expect(capture).not.toHaveBeenCalledWith(
        'project_unbuilt_action_selected',
        expect.anything(),
      );
    });

    it('goes back from the details to the picked proposal', async () => {
      await openPicker();
      await userEvent.click(
        screen.getByRole('button', { name: 'Pick Safer crossing' }),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
      await userEvent.click(screen.getByRole('button', { name: 'Back' }));

      expect(
        screen.getByRole('heading', { name: 'Which proposal?' }),
      ).toBeTruthy();
      expect(
        screen.getByRole('heading', { name: 'History that comes with it' }),
      ).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
    });

    it('drops the pick when the person starts from scratch instead', async () => {
      await openPicker();
      await userEvent.click(
        screen.getByRole('button', { name: 'Pick Safer crossing' }),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Back' }));
      await userEvent.click(
        screen.getByRole('radio', { name: /From scratch/ }),
      );
      await userEvent.click(
        screen.getByRole('radio', { name: /A selected proposal/ }),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

      expect(
        screen.getByRole('button', { name: 'Pick Safer crossing' }),
      ).toBeTruthy();
    });
  });
});

const unconvertedProposal = ({
  proposalId,
  title,
  submitter,
}: {
  proposalId: string;
  title: string;
  submitter: string;
}) => ({
  proposalId,
  proposalProfileId: `${proposalId}-profile`,
  title,
  processInstanceId: 'instance-1',
  processName: 'Neighborhood Budget',
  submittedBy: {
    id: `${submitter}-profile`,
    name: submitter,
    avatarImageName: null,
  },
  voteCount: 21,
  selectedAt: '2026-12-01T00:00:00.000Z',
});
