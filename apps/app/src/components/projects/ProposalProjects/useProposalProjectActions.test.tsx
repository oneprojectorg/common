import type { ProjectStatus } from '@op/common/client';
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
import type * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import type { ProjectSourceProposal } from './proposalRows';
import { useProposalProjectActions } from './useProposalProjectActions';

const INSTANCE_ID = '00000000-0000-4000-8000-000000000010';

const {
  flag,
  answer,
  queryOptions,
  push,
  createFromProposals,
  invalidate,
  capture,
  toast,
  prefill,
  account,
} = vi.hoisted(() => {
  const orNull = <T,>(value: T): T | null => value;

  return {
    flag: { isEnabled: true },
    prefill: {
      steward: orNull({ id: 'office', name: 'City Office', avatarImage: null }),
      process: { name: 'Neighborhood Budget' },
      followerCount: 3,
      submitterOrganizations: [] as Array<{
        proposalId: string;
        organization: { id: string; name: string; avatarImage: null };
      }>,
    },
    account: {
      currentProfileId: 'person-profile',
      organizationUsers: [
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
      ],
    },
    answer: {
      data: undefined as
        | {
            items: Array<{
              proposalId: string;
              projectId: string;
              slug: string;
              name: string;
              status: ProjectStatus;
            }>;
            canCreateProjects: boolean;
            processProjectCount?: number;
          }
        | undefined,
    },
    queryOptions: vi.fn(),
    push: vi.fn(),
    createFromProposals: vi.fn(),
    invalidate: vi.fn(),
    capture: vi.fn(),
    toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
  };
});

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: () => flag.isEnabled,
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/en/decisions/a-decision',
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

vi.mock('@/utils/UserProvider', () => ({
  useRequiredUser: () => ({ user: account }),
}));

vi.mock('posthog-js', () => ({ default: { capture } }));
vi.mock('posthog-js/react', () => ({ usePostHog: () => ({ capture }) }));
vi.mock('@op/sense/Toast', () => ({ toast }));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      client: {
        projects: { createFromProposals: { mutate: createFromProposals } },
      },
      projects: { invalidate },
    }),
    projects: {
      listByProposals: {
        useQuery: (_input: object, options: { enabled: boolean }) => {
          queryOptions(options);
          return { data: options.enabled ? answer.data : undefined };
        },
      },
      getProposalPrefill: {
        useSuspenseQuery: () => [prefill],
      },
    },
    taxonomy: {
      getGeoNames: {
        useQuery: () => ({ data: undefined, isFetching: false }),
      },
    },
  },
}));

const proposal = (id: string, title: string): ProjectSourceProposal => ({
  id,
  profile: { name: title },
  proposalData: { title, category: ['Parks'], attachmentIds: [] },
  formSchema: null,
  documentContent: undefined,
});

const proposals = [
  proposal('converted', 'Safer crossing'),
  proposal('open', 'Shade trees'),
  proposal('other', 'Bike racks'),
];

const Harness = () => {
  const actions = useProposalProjectActions({
    instanceId: INSTANCE_ID,
    proposals,
  });

  return (
    <>
      {proposals.map(({ id }) => (
        <div key={id} data-testid={id} data-selected={actions.isSelected(id)}>
          {actions.getSelectControl(
            proposals.find((item) => item.id === id) ?? proposal(id, id),
          )}
          {actions.getAction(id)}
        </div>
      ))}
      {actions.bar}
    </>
  );
};

const renderHarness = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={en}>
        <Harness />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );

const converted: {
  proposalId: string;
  projectId: string;
  slug: string;
  name: string;
  status: ProjectStatus;
} = {
  proposalId: 'converted',
  projectId: 'project-1',
  slug: 'safer-crossing',
  name: 'Safer crossing',
  status: { id: 'in_progress', label: null, kind: 'in_progress', color: null },
};

const bar = () => screen.getByRole('region', { name: 'Create projects' });

describe('useProposalProjectActions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    flag.isEnabled = true;
    answer.data = { items: [converted], canCreateProjects: true };
    prefill.steward = { id: 'office', name: 'City Office', avatarImage: null };
    prefill.followerCount = 3;
    prefill.submitterOrganizations = [];
    for (const item of proposals) {
      item.proposalData = proposal(item.id, item.profile.name).proposalData;
      delete item.submittedBy;
    }
  });

  afterEach(cleanup);

  it('offers Open project on a proposal that is a project, and Create project on the others to a caller who may create', async () => {
    renderHarness();

    expect(screen.getByTestId('converted').textContent).toContain(
      en.projects.inProgressStatus,
    );
    expect(screen.getByTestId('open').textContent).not.toContain(
      en.projects.inProgressStatus,
    );

    const openLink = screen.getByRole('link', {
      name: 'Open project: Safer crossing',
    });
    expect(openLink.getAttribute('href')).toContain('/projects/safer-crossing');
    expect(screen.getByTestId('converted').querySelector('button')).toBeNull();

    await userEvent.click(
      within(screen.getByTestId('open')).getByRole('button', {
        name: 'Create project',
      }),
    );
    expect(push).toHaveBeenCalledWith(
      `/en/projects/new?processInstanceId=${INSTANCE_ID}&proposalId=open`,
    );
  });

  it('shows Archived on a proposal whose project is archived', () => {
    answer.data = {
      items: [
        {
          ...converted,
          status: {
            id: 'archived',
            label: null,
            kind: 'archived',
            color: null,
          },
        },
      ],
      canCreateProjects: false,
    };
    renderHarness();

    expect(screen.getByTestId('converted').textContent).toContain(
      en.projects.archivedStatus,
    );
  });

  it('opens the newest project of a proposal that is in several', () => {
    answer.data = {
      items: [
        { ...converted, projectId: 'project-2', slug: 'newer', name: 'Newer' },
        converted,
      ],
      canCreateProjects: true,
    };
    renderHarness();

    expect(
      screen
        .getByRole('link', { name: 'Open project: Newer' })
        .getAttribute('href'),
    ).toContain('/projects/newer');
  });

  it('lets only the proposals that are not a project be picked, and counts them in the bar', async () => {
    renderHarness();

    expect(
      within(screen.getByTestId('converted')).queryByRole('checkbox'),
    ).toBeNull();
    expect(
      within(bar()).getByText('0 proposals becoming projects'),
    ).toBeTruthy();
    expect(
      within(bar())
        .getByRole('button', { name: 'Create project' })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(
      within(bar()).queryByRole('button', { name: 'Combine into one project' }),
    ).toBeNull();

    await userEvent.click(
      screen.getByRole('checkbox', {
        name: 'Add Shade trees to the projects to create',
      }),
    );

    expect(screen.getByTestId('open').dataset.selected).toBe('true');
    expect(
      within(bar()).getByText('1 proposal becoming a project'),
    ).toBeTruthy();
    expect(
      within(bar())
        .getByRole('button', { name: 'Create project' })
        .hasAttribute('disabled'),
    ).toBe(false);
    expect(
      within(bar()).getByRole('button', { name: 'Select all 2' }),
    ).toBeTruthy();
  });

  it('selects all the proposals that can become projects, then offers Clear and Combine', async () => {
    renderHarness();

    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Select all 2' }),
    );

    expect(
      within(bar()).getByText('2 proposals becoming projects'),
    ).toBeTruthy();
    expect(
      within(bar()).getByRole('button', { name: 'Combine into one project' }),
    ).toBeTruthy();
    expect(
      within(bar()).getByRole('button', { name: 'Create 2 projects' }),
    ).toBeTruthy();
    expect(capture).toHaveBeenCalledWith('proposal_projects_all_selected', {
      process_instance_id: INSTANCE_ID,
      proposal_count: 2,
    });

    await userEvent.click(within(bar()).getByRole('button', { name: 'Clear' }));

    expect(
      within(bar()).getByText('0 proposals becoming projects'),
    ).toBeTruthy();
  });

  it('makes one project per picked proposal from the setup', async () => {
    createFromProposals.mockResolvedValue({
      items: [{ slug: 'a' }, { slug: 'b' }],
    });
    renderHarness();

    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Select all 2' }),
    );
    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Create 2 projects' }),
    );

    const setup = await screen.findByRole('dialog', {
      name: 'Create 2 projects',
    });
    expect(capture).toHaveBeenCalledWith('proposal_projects_setup_opened', {
      process_instance_id: INSTANCE_ID,
      proposal_count: 2,
      mode: 'separate',
    });
    expect(within(setup).getByText('Shade trees')).toBeTruthy();
    expect(within(setup).getByText('Bike racks')).toBeTruthy();
    // No picked proposal asks for an amount.
    expect(
      within(setup).queryByRole('columnheader', { name: 'Amount' }),
    ).toBeNull();

    await userEvent.click(
      within(setup).getByRole('button', { name: 'Create 2 projects' }),
    );

    await waitFor(() =>
      expect(createFromProposals).toHaveBeenCalledWith({
        processInstanceId: INSTANCE_ID,
        stewardProfileIds: ['office'],
        updateCadence: { kind: 'interval', months: 3 },
        projects: [{ proposalIds: ['open'] }, { proposalIds: ['other'] }],
      }),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('2 projects created', {
        description: 'Each one keeps its proposal history.',
        action: { label: 'View projects', onClick: expect.any(Function) },
      }),
    );
    toast.success.mock.calls[0]?.[1]?.action?.onClick();
    expect(push).toHaveBeenCalledWith(
      expect.stringMatching(/\/decisions\/a-decision\?tab=projects$/),
    );
    expect(invalidate).toHaveBeenCalled();
  });

  it('shows the submitting organization under a proposal in the setup, else its category, never the person', async () => {
    const shadeTrees = proposals[1];
    if (!shadeTrees) {
      throw new Error('Missing fixture');
    }
    shadeTrees.submittedBy = {
      id: 'person',
      slug: 'maya',
      name: 'Maya Person',
    };
    prefill.submitterOrganizations = [
      {
        proposalId: 'other',
        organization: { id: 'office', name: 'City Office', avatarImage: null },
      },
    ];
    renderHarness();

    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Select all 2' }),
    );
    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Combine into one project' }),
    );

    const table = within(
      await screen.findByRole('dialog', {
        name: 'Combine 2 proposals into one project',
      }),
    ).getByRole('table');
    const [, shadeRow, bikeRow] = within(table).getAllByRole('row');
    expect(shadeRow?.textContent).toBe('Shade treesParks');
    expect(bikeRow?.textContent).toBe('Bike racksCity Office');
  });

  it('makes one combined project only once it has a name', async () => {
    createFromProposals.mockResolvedValue({ items: [{ slug: 'together' }] });
    renderHarness();

    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Select all 2' }),
    );
    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Combine into one project' }),
    );

    const setup = await screen.findByRole('dialog', {
      name: 'Combine 2 proposals into one project',
    });
    const submit = within(setup).getByRole('button', {
      name: 'Create project',
    });
    expect(submit.hasAttribute('disabled')).toBe(true);

    expect(
      within(setup).getByText(
        'Everyone who followed one of the proposals follows the project.',
      ),
    ).toBeTruthy();

    await userEvent.type(within(setup).getByLabelText('Name'), 'Green street');
    await userEvent.click(submit);

    await waitFor(() =>
      expect(createFromProposals).toHaveBeenCalledWith({
        processInstanceId: INSTANCE_ID,
        stewardProfileIds: ['office'],
        updateCadence: { kind: 'interval', months: 3 },
        projects: [
          {
            proposalIds: ['open', 'other'],
            name: 'Green street',
            description: '',
            location: null,
          },
        ],
      }),
    );
  });

  it('places the combined project at a place one of the proposals named, or somewhere else', async () => {
    createFromProposals.mockResolvedValue({ items: [{ slug: 'together' }] });
    const [, open, other] = proposals;
    if (!open || !other) {
      throw new Error('The fixture needs three proposals');
    }
    open.proposalData = {
      ...open.proposalData,
      location: { lat: 1, lng: 2, address: 'School Street' },
    };
    other.proposalData = {
      ...other.proposalData,
      location: { lat: 3, lng: 4, address: 'River Park' },
    };
    renderHarness();

    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Select all 2' }),
    );
    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Combine into one project' }),
    );
    const setup = await screen.findByRole('dialog', {
      name: 'Combine 2 proposals into one project',
    });

    const places = within(setup).getByRole('radiogroup', { name: 'Location' });
    const first = within(places).getByRole('radio', { name: /School Street/ });
    expect(first.getAttribute('aria-checked')).toBe('true');
    expect(within(places).getByText('Shade trees').tagName).toBe('BDI');
    expect(within(places).getAllByRole('radio')).toHaveLength(3);

    await userEvent.click(
      within(places).getByRole('radio', { name: /Somewhere else/ }),
    );
    expect(
      within(setup).getByRole('combobox', { name: 'Location' }),
    ).toBeTruthy();

    await userEvent.click(
      within(places).getByRole('radio', { name: /River Park/ }),
    );
    await userEvent.type(within(setup).getByLabelText('Name'), 'Green street');
    await userEvent.click(
      within(setup).getByRole('button', { name: 'Create project' }),
    );

    await waitFor(() =>
      expect(createFromProposals).toHaveBeenCalledWith({
        processInstanceId: INSTANCE_ID,
        stewardProfileIds: ['office'],
        updateCadence: { kind: 'interval', months: 3 },
        projects: [
          {
            proposalIds: ['open', 'other'],
            name: 'Green street',
            description: '',
            location: { lat: 3, lng: 4, address: 'River Park' },
          },
        ],
      }),
    );
  });

  it('lets the person pick the stewards when a person runs the process', async () => {
    prefill.steward = null;
    prefill.followerCount = 0;
    createFromProposals.mockResolvedValue({
      items: [{ slug: 'a' }, { slug: 'b' }],
    });
    renderHarness();

    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Select all 2' }),
    );
    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Combine into one project' }),
    );

    const setup = await screen.findByRole('dialog', {
      name: 'Combine 2 proposals into one project',
    });
    expect(within(setup).queryByText(/Runs/)).toBeNull();
    expect(within(setup).queryByText(/Everyone who followed/)).toBeNull();
    expect(within(setup).getByText('Garden Club')).toBeTruthy();
    expect(
      within(setup).getByRole('button', { name: 'Add an organization' }),
    ).toBeTruthy();

    await userEvent.type(within(setup).getByLabelText('Name'), 'Green street');
    await userEvent.click(
      within(setup).getByRole('button', { name: 'Create project' }),
    );

    await waitFor(() =>
      expect(createFromProposals).toHaveBeenCalledWith(
        expect.objectContaining({ stewardProfileIds: ['garden-club'] }),
      ),
    );
  });

  it('suggests the submitting organization of each proposal in its row, and asks it only once added', async () => {
    prefill.submitterOrganizations = [
      {
        proposalId: 'open',
        organization: { id: 'food-bank', name: 'Food Bank', avatarImage: null },
      },
      {
        proposalId: 'other',
        organization: { id: 'office', name: 'City Office', avatarImage: null },
      },
    ];
    createFromProposals.mockResolvedValue({
      items: [{ slug: 'a' }, { slug: 'b' }],
    });
    renderHarness();

    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Select all 2' }),
    );
    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Create 2 projects' }),
    );
    const setup = await screen.findByRole('dialog', {
      name: 'Create 2 projects',
    });

    expect(
      within(setup).getByRole('columnheader', { name: 'Co-steward' }),
    ).toBeTruthy();
    // The organization that runs the process gets no suggestion.
    expect(
      within(setup).queryByRole('button', { name: /Add City Office/ }),
    ).toBeNull();

    await userEvent.click(
      within(setup).getByRole('button', {
        name: 'Add Food Bank as a co-steward of Shade trees',
      }),
    );

    expect(within(setup).getByText('Asked to co-steward.')).toBeTruthy();
    expect(capture).toHaveBeenCalledWith('project_create_steward_added', {
      steward_profile_id: 'food-bank',
      is_suggestion: true,
    });

    await userEvent.click(
      within(setup).getByRole('button', { name: 'Create 2 projects' }),
    );

    await waitFor(() =>
      expect(createFromProposals).toHaveBeenCalledWith({
        processInstanceId: INSTANCE_ID,
        stewardProfileIds: ['office'],
        updateCadence: { kind: 'interval', months: 3 },
        projects: [
          { proposalIds: ['open'], stewardProfileIds: ['food-bank'] },
          { proposalIds: ['other'] },
        ],
      }),
    );
  });

  it('sends no row suggestion the person removed again', async () => {
    prefill.submitterOrganizations = [
      {
        proposalId: 'open',
        organization: { id: 'food-bank', name: 'Food Bank', avatarImage: null },
      },
    ];
    createFromProposals.mockResolvedValue({
      items: [{ slug: 'a' }, { slug: 'b' }],
    });
    renderHarness();

    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Select all 2' }),
    );
    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Create 2 projects' }),
    );
    const setup = await screen.findByRole('dialog', {
      name: 'Create 2 projects',
    });

    await userEvent.click(
      within(setup).getByRole('button', {
        name: 'Add Food Bank as a co-steward of Shade trees',
      }),
    );
    await userEvent.click(
      within(setup).getByRole('button', { name: 'Remove Food Bank' }),
    );
    await userEvent.click(
      within(setup).getByRole('button', { name: 'Create 2 projects' }),
    );

    await waitFor(() =>
      expect(createFromProposals).toHaveBeenCalledWith({
        processInstanceId: INSTANCE_ID,
        stewardProfileIds: ['office'],
        updateCadence: { kind: 'interval', months: 3 },
        projects: [{ proposalIds: ['open'] }, { proposalIds: ['other'] }],
      }),
    );
  });

  it('suggests the submitting organizations of a combined project beside its steward', async () => {
    prefill.submitterOrganizations = [
      {
        proposalId: 'open',
        organization: { id: 'food-bank', name: 'Food Bank', avatarImage: null },
      },
      {
        proposalId: 'other',
        organization: { id: 'food-bank', name: 'Food Bank', avatarImage: null },
      },
    ];
    createFromProposals.mockResolvedValue({ items: [{ slug: 'together' }] });
    renderHarness();

    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Select all 2' }),
    );
    await userEvent.click(
      within(bar()).getByRole('button', { name: 'Combine into one project' }),
    );
    const setup = await screen.findByRole('dialog', {
      name: 'Combine 2 proposals into one project',
    });

    expect(
      within(setup).getByText('Suggested. It submitted one of the proposals.'),
    ).toBeTruthy();
    await userEvent.click(
      within(setup).getByRole('button', {
        name: 'Add Food Bank as a co-steward',
      }),
    );
    expect(within(setup).getByText('Asked to co-steward.')).toBeTruthy();

    await userEvent.type(within(setup).getByLabelText('Name'), 'Green street');
    await userEvent.click(
      within(setup).getByRole('button', { name: 'Create project' }),
    );

    await waitFor(() =>
      expect(createFromProposals).toHaveBeenCalledWith(
        expect.objectContaining({
          stewardProfileIds: ['office', 'food-bank'],
        }),
      ),
    );
  });

  it('shows no select control and no bar to a caller the server does not allow', () => {
    answer.data = { items: [converted], canCreateProjects: false };
    renderHarness();

    expect(screen.queryByRole('button', { name: 'Create project' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(
      screen.queryByRole('region', { name: 'Create projects' }),
    ).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Open project: Safer crossing' }),
    ).toBeTruthy();
  });

  it('renders nothing and does not read while the projects flag is off', () => {
    flag.isEnabled = false;
    renderHarness();

    expect(queryOptions).toHaveBeenCalledWith({ enabled: false });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
