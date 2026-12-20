import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createProcessWithSelection } from '../../test/helpers/processSelectionTestUtils';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

describeAccessTierGating('projects.listProcessesWithUnconvertedProposals', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.listProcessesWithUnconvertedProposals({}),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.listProcessesWithUnconvertedProposals({}),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.listProcessesWithUnconvertedProposals({}),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.projects.listProcessesWithUnconvertedProposals({}),
      );
    },
  ),
});

describe.concurrent('projects.listProcessesWithUnconvertedProposals', () => {
  it('counts the selected proposals that are not a project yet, until none is left', async (context) => {
    const { caller, projects, instanceId, selected } =
      await createProcessWithSelection(context, { selectedCount: 2 });
    const [first, second] = selected;

    if (!first || !second) {
      throw new Error('Two selected proposals are needed');
    }

    const listOwn = async () =>
      (
        await caller.projects.listProcessesWithUnconvertedProposals({
          limit: 100,
        })
      ).items.filter(
        ({ processInstanceId }) => processInstanceId === instanceId,
      );

    expect(await listOwn()).toEqual([
      expect.objectContaining({
        processInstanceId: instanceId,
        unconvertedProposalCount: 2,
        selectedAt: expect.any(String),
      }),
    ]);

    const { items: firstProjects } = await caller.projects.createFromProposals({
      processInstanceId: instanceId,
      projects: [{ proposalIds: [first.id], name: `From ${first.id}` }],
    });
    firstProjects.forEach((project) => projects.trackProject(project));

    expect(await listOwn()).toEqual([
      expect.objectContaining({ unconvertedProposalCount: 1 }),
    ]);

    const { items: secondProjects } = await caller.projects.createFromProposals(
      {
        processInstanceId: instanceId,
        projects: [{ proposalIds: [second.id], name: `From ${second.id}` }],
      },
    );
    secondProjects.forEach((project) => projects.trackProject(project));

    expect(await listOwn()).toEqual([]);
  });

  it('leaves out a process whose decisions the caller does not administer', async (context) => {
    const { projects, setup } = await createProcessWithSelection(context);
    const organizationAdmin = await projects.createUser();
    await projects.addOrganizationMember({
      user: organizationAdmin,
      organizationId: setup.organization.id,
      role: 'Admin',
    });
    const caller = await createAuthenticatedCaller(
      organizationAdmin.email ?? '',
    );

    expect(
      await caller.projects.listProcessesWithUnconvertedProposals({}),
    ).toEqual({ items: [], next: null });
  });

  it('leaves out a process in whose organization the caller may not make a project', async (context) => {
    const { decisions, projects, instanceProfileId } =
      await createProcessWithSelection(context);
    const outsider = await projects.createUser();
    await decisions.grantProfileAccess(
      instanceProfileId,
      outsider.id,
      outsider.email ?? '',
    );
    const caller = await createAuthenticatedCaller(outsider.email ?? '');

    expect(
      await caller.projects.listProcessesWithUnconvertedProposals({}),
    ).toEqual({ items: [], next: null });
  });
});
