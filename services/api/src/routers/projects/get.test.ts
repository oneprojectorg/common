import {
  TestDecisionsDataManager,
  TestProjectsDataManager,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  ProposalStatus,
  decisionProcessResultSelections,
  decisionProcessResults,
  processInstances,
  proposals,
} from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

describeAccessTierGating('projects.get', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.get({ slug: 'x' }),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.get({ slug: 'x' }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.get({ slug: 'x' }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.projects.get({ slug: 'x' }));
    },
  ),
});

describe.concurrent('projects.get', () => {
  it('returns the project with its stewards and what the caller may do on it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, outsider] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
    ]);
    const [adminCaller, memberCaller, outsiderCaller] = await Promise.all([
      createAuthenticatedCaller(steward.admin.email ?? ''),
      createAuthenticatedCaller(steward.member.email ?? ''),
      createAuthenticatedCaller(outsider.email ?? ''),
    ]);

    const [asAdmin, asMember, asOutsider] = await Promise.all([
      adminCaller.projects.get({ slug: project.slug }),
      memberCaller.projects.get({ slug: project.slug }),
      outsiderCaller.projects.get({ slug: project.slug }),
    ]);

    expect(asAdmin).toMatchObject({
      id: project.id,
      slug: project.slug,
      stewards: [
        { id: steward.profileId, type: 'org', bio: null, avatarImage: null },
      ],
      access: {
        update: true,
        delete: true,
        admin: true,
        setUpdateCadence: true,
      },
    });
    expect(asMember.access).toEqual({
      update: false,
      delete: false,
      admin: false,
      setUpdateCadence: false,
    });
    expect(asOutsider.access).toEqual({
      update: false,
      delete: false,
      admin: false,
      setUpdateCadence: false,
    });
  });

  it('returns every steward with its acceptance, accepted first', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const pending = await testData.addPendingSteward({ project });
    const accepted = await testData.addSteward({ project });
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const { stewards } = await caller.projects.get({ slug: project.slug });

    expect(stewards).toEqual([
      expect.objectContaining({
        id: steward.profileId,
        acceptedAt: expect.any(String),
      }),
      expect.objectContaining({
        id: accepted.profileId,
        acceptedAt: expect.any(String),
      }),
      expect.objectContaining({ id: pending.profileId, acceptedAt: null }),
    ]);
  });

  it('counts the top-level updates, not the replies or the reason of an archive', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const { project: otherProject } = await testData.createProject({
      steward,
    });
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const before = await caller.projects.get({ slug: project.slug });
    const first = await caller.posts.createPost({
      content: 'Planning.',
      profileId: project.profileId,
    });
    await caller.posts.createPost({
      content: 'Work started.',
      profileId: project.profileId,
    });
    await caller.posts.createPost({
      content: 'A reply.',
      parentPostId: first.id,
    });
    await caller.posts.createPost({
      content: 'Elsewhere.',
      profileId: otherProject.profileId,
    });
    const after = await caller.projects.get({ slug: project.slug });
    const archiveReason = await caller.posts.createPost({
      content: 'The site closed.',
      profileId: project.profileId,
    });
    await caller.projects.setStatus({
      projectId: project.id,
      status: 'archived',
      postId: archiveReason.id,
    });
    const archived = await caller.projects.get({ slug: project.slug });

    expect(before.updateCount).toBe(0);
    expect(after.updateCount).toBe(2);
    expect(archived.updateCount).toBe(2);
  });

  it('names the stewards linked at creation as its creators', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    await testData.addSteward({ project });
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const { creators } = await caller.projects.get({ slug: project.slug });

    expect(creators).toEqual([
      expect.objectContaining({ id: steward.profileId, type: 'org' }),
    ]);
  });
});

const SUBMITTED_AT = '2026-01-05T10:00:00.000Z';
const SELECTED_AT = '2026-02-10T10:00:00.000Z';

/**
 * A process its organization runs, with proposals that a successful results
 * run selected, each with an amount and the categories given. The setup user
 * makes the projects.
 */
const createSelectedProposals = async (
  {
    task,
    onTestFinished,
  }: {
    task: { id: string };
    onTestFinished: (fn: () => Promise<void> | void) => void;
  },
  categoriesOfEach: string[][],
) => {
  const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
  const projects = new TestProjectsDataManager(task.id, onTestFinished);
  const setup = await decisions.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const instanceId = setup.instance.instance.id;
  await db
    .update(processInstances)
    .set({ stewardProfileId: setup.organization.profileId })
    .where(eq(processInstances.id, instanceId));

  const selected = await Promise.all(
    categoriesOfEach.map(async (category, index) => {
      const proposal = await decisions.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Selected ${index} ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      });
      const row = await db.query.proposals.findFirst({
        where: { id: proposal.id },
        columns: { proposalData: true },
      });
      const proposalData =
        typeof row?.proposalData === 'object' && row.proposalData !== null
          ? row.proposalData
          : {};
      await db
        .update(proposals)
        .set({
          createdAt: SUBMITTED_AT,
          proposalData: {
            ...proposalData,
            budget: { amount: 22000 + index, currency: 'USD' },
            category,
          },
        })
        .where(eq(proposals.id, proposal.id));
      return proposal;
    }),
  );

  const [result] = await db
    .insert(decisionProcessResults)
    .values({
      processInstanceId: instanceId,
      success: true,
      executedAt: SELECTED_AT,
      selectedCount: selected.length,
      voterCount: 0,
    })
    .returning();
  if (!result) {
    throw new Error('Failed to insert a result');
  }
  await db.insert(decisionProcessResultSelections).values(
    selected.map((proposal, index) => ({
      processResultId: result.id,
      proposalId: proposal.id,
      selectionRank: index + 1,
    })),
  );

  const caller = await createAuthenticatedCaller(setup.userEmail);
  const createProject = async (proposalIds: string[]) => {
    const { items } = await caller.projects.createFromProposals({
      processInstanceId: instanceId,
      projects: [{ proposalIds }],
    });
    const [project] = items;
    if (!project) {
      throw new Error('No project made');
    }
    projects.trackProject(project);
    return project;
  };

  return { caller, instanceId, selected, createProject };
};

describe.concurrent('projects.get for a project made from proposals', () => {
  it('returns the amount and categories of its proposal, and when it was submitted and selected', async (context) => {
    const { caller, selected, createProject } = await createSelectedProposals(
      context,
      [['Parks', 'Youth']],
    );
    const [proposal] = selected;
    if (!proposal) {
      throw new Error('Seed failed: no proposal');
    }
    const project = await createProject([proposal.id]);

    const result = await caller.projects.get({ slug: project.slug });

    expect(result.amount).toEqual({ amount: 22000, currency: 'USD' });
    expect(result.categories).toEqual(['Parks', 'Youth']);
    expect(result.proposals).toEqual([
      expect.objectContaining({
        id: proposal.id,
        submittedBy: expect.objectContaining({ isAnonymous: false }),
        selectedAt: expect.any(String),
        voteCount: 0,
      }),
    ]);
    const [origin] = result.proposals;
    expect(new Date(origin?.submittedAt ?? '').toISOString()).toBe(
      SUBMITTED_AT,
    );
    expect(new Date(origin?.selectedAt ?? '').toISOString()).toBe(SELECTED_AT);
  });

  it('gives a combined project no amount, and only the categories its proposals share', async (context) => {
    const { caller, selected, createProject } = await createSelectedProposals(
      context,
      [
        ['Parks', 'Youth'],
        ['Youth', 'Arts'],
      ],
    );
    const project = await createProject(selected.map(({ id }) => id));

    const result = await caller.projects.get({ slug: project.slug });

    expect(result.amount).toBeNull();
    expect(result.categories).toEqual(['Youth']);
    expect(result.proposals.map(({ id }) => id)).toEqual(
      selected.map(({ id }) => id),
    );
  });

  it('lists the amount and categories on the process list', async (context) => {
    const { caller, instanceId, selected, createProject } =
      await createSelectedProposals(context, [['Parks']]);
    const [proposal] = selected;
    if (!proposal) {
      throw new Error('Seed failed: no proposal');
    }
    await createProject([proposal.id]);

    const { items } = await caller.projects.list({
      processInstanceIds: [instanceId],
      limit: 10,
    });

    expect(items).toEqual([
      expect.objectContaining({
        amount: { amount: 22000, currency: 'USD' },
        categories: ['Parks'],
      }),
    ]);
  });
});
