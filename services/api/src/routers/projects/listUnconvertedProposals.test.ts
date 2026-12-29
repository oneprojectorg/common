import { db, eq } from '@op/db/client';
import { profiles } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createProcessWithSelection } from '../../test/helpers/processSelectionTestUtils';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

describeAccessTierGating('projects.listUnconvertedProposals', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.listUnconvertedProposals({}),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.listUnconvertedProposals({}),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.listUnconvertedProposals({}),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.projects.listUnconvertedProposals({}),
      );
    },
  ),
});

describe.concurrent('projects.listUnconvertedProposals', () => {
  it('lists the selected proposals with their process, submitter and votes, and leaves out the others', async (context) => {
    const { caller, instanceId, selected, setup } =
      await createProcessWithSelection(context, { selectedCount: 2 });
    const submitter = await getSubmitter(selected[0]?.id);

    const { items, next } = await caller.projects.listUnconvertedProposals({});

    expect(next).toBeNull();
    expect(items).toHaveLength(2);
    expect(items.map(({ proposalId }) => proposalId).sort()).toEqual(
      selected.map(({ id }) => id).sort(),
    );
    expect(items[0]).toEqual({
      proposalId: expect.any(String),
      proposalProfileId: expect.any(String),
      title: expect.stringContaining('Selected'),
      processInstanceId: instanceId,
      processName: setup.instance.instance.name,
      submittedBy: {
        id: submitter.id,
        name: submitter.name,
        avatarImageName: null,
      },
      voteCount: 0,
      selectedAt: expect.any(String),
    });
  });

  it('finds a proposal by a word of its title or of its submitter name', async (context) => {
    const { caller, selected } = await createProcessWithSelection(context, {
      selectedCount: 2,
    });
    const [first, second] = selected;

    if (!first || !second) {
      throw new Error('Two selected proposals are needed');
    }

    await db
      .update(profiles)
      .set({ name: `Community garden ${context.task.id}` })
      .where(eq(profiles.id, second.profileId));
    const submitter = await getSubmitter(first.id);
    const byTitle = await caller.projects.listUnconvertedProposals({
      query: `GARDEN ${context.task.id}`,
    });
    const bySubmitter = await caller.projects.listUnconvertedProposals({
      query: submitter.name,
    });
    const noMatch = await caller.projects.listUnconvertedProposals({
      query: `nothing-matches-${context.task.id}`,
    });

    expect(byTitle.items.map(({ proposalId }) => proposalId)).toEqual([
      second.id,
    ]);
    expect(bySubmitter.items).toHaveLength(2);
    expect(noMatch.items).toEqual([]);
  });

  it('pages through the proposals with a cursor', async (context) => {
    const { caller, selected } = await createProcessWithSelection(context, {
      selectedCount: 3,
    });

    const firstPage = await caller.projects.listUnconvertedProposals({
      limit: 2,
    });
    const secondPage = await caller.projects.listUnconvertedProposals({
      limit: 2,
      cursor: firstPage.next,
    });

    expect(firstPage.items).toHaveLength(2);
    expect(secondPage).toEqual({ items: [expect.any(Object)], next: null });
    expect(
      [...firstPage.items, ...secondPage.items]
        .map(({ proposalId }) => proposalId)
        .sort(),
    ).toEqual(selected.map(({ id }) => id).sort());
  });

  it('leaves out a proposal once it is a project', async (context) => {
    const { caller, projects, instanceId, selected } =
      await createProcessWithSelection(context, { selectedCount: 2 });
    const [first, second] = selected;

    if (!first || !second) {
      throw new Error('Two selected proposals are needed');
    }

    const { items: created } = await caller.projects.createFromProposals({
      processInstanceId: instanceId,
      projects: [{ proposalIds: [first.id], name: `From ${first.id}` }],
    });
    created.forEach((project) => projects.trackProject(project));

    const { items } = await caller.projects.listUnconvertedProposals({});

    expect(items.map(({ proposalId }) => proposalId)).toEqual([second.id]);
  });

  it('lists the proposals of a process a person runs', async (context) => {
    const { caller, instanceId, selected } = await createProcessWithSelection(
      context,
      { runBy: 'individual' },
    );

    const { items } = await caller.projects.listUnconvertedProposals({});

    expect(items).toEqual([
      expect.objectContaining({
        proposalId: selected[0]?.id,
        processInstanceId: instanceId,
      }),
    ]);
  });

  it('lists nothing to a person who does not administer the decisions of the process', async (context) => {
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

    expect(await caller.projects.listUnconvertedProposals({})).toEqual({
      items: [],
      next: null,
    });
  });

  it('lists nothing to a decisions admin who may not make a project in the organization', async (context) => {
    const { decisions, projects, instanceProfileId } =
      await createProcessWithSelection(context);
    const outsider = await projects.createUser();
    await decisions.grantProfileAccess(
      instanceProfileId,
      outsider.id,
      outsider.email ?? '',
    );
    const caller = await createAuthenticatedCaller(outsider.email ?? '');

    expect(await caller.projects.listUnconvertedProposals({})).toEqual({
      items: [],
      next: null,
    });
  });
});

const getSubmitter = async (proposalId: string | undefined) => {
  if (!proposalId) {
    throw new Error('A selected proposal is needed');
  }

  const proposal = await db.query.proposals.findFirst({
    where: { id: proposalId },
    columns: {},
    with: { submittedBy: { columns: { id: true, name: true } } },
  });

  if (!proposal) {
    throw new Error(`No proposal ${proposalId}`);
  }

  return proposal.submittedBy;
};
