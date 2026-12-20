import { mockCollab } from '@op/collab/testing';
import {
  TestDecisionsDataManager,
  TestProjectsDataManager,
} from '@op/common/testing';
import { mockCapture } from '@op/common/testing/mocks/posthog';
import { db, eq } from '@op/db/client';
import {
  ProposalRelationshipType,
  ProposalStatus,
  decisionProcessResultSelections,
  decisionProcessResults,
  processInstances,
  proposalRelationships,
  proposals,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { describe, expect, it, vi } from 'vitest';

import { createAuthenticatedCaller } from '../../test/supabase-utils';

type TestContext = {
  task: { id: string };
  onTestFinished: (fn: () => Promise<void> | void) => void;
};

/**
 * A process run by the setup user's organization, with `selectedCount`
 * proposals in its latest successful result and one proposal outside it.
 */
const createProcessWithSelection = async (
  { task, onTestFinished }: TestContext,
  { selectedCount = 1 }: { selectedCount?: number } = {},
) => {
  const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
  const projects = new TestProjectsDataManager(task.id, onTestFinished);
  const setup = await decisions.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const { instance } = setup;

  await db
    .update(processInstances)
    .set({ stewardProfileId: setup.organization.profileId })
    .where(eq(processInstances.id, instance.instance.id));

  const createProposal = (title: string) =>
    decisions.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: {
        title,
        location: { lat: 39.96, lng: -83, address: 'Main Street' },
      },
      status: ProposalStatus.SUBMITTED,
    });

  const selected = await Promise.all(
    Array.from({ length: selectedCount }, (_, index) =>
      createProposal(`Selected ${index} ${task.id}`),
    ),
  );
  const notSelected = await createProposal(`Not selected ${task.id}`);

  const [result] = await db
    .insert(decisionProcessResults)
    .values({
      processInstanceId: instance.instance.id,
      success: true,
      selectedCount,
      voterCount: 1,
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

  return {
    decisions,
    projects,
    setup,
    instanceId: instance.instance.id,
    instanceProfileId: instance.profileId,
    selected,
    notSelected,
    caller,
  };
};

const selectedProposal = <T>(selected: T[]): T => {
  const [first] = selected;

  if (!first) {
    throw new Error('No selected proposal');
  }

  return first;
};

describe.concurrent('projects.createFromProposals', () => {
  it('makes a project from a selected proposal, stewarded by the organization that runs the process', async (context) => {
    const { projects, setup, instanceId, selected, caller } =
      await createProcessWithSelection(context);
    const proposal = selectedProposal(selected);

    const project = await caller.projects.createFromProposals({
      processInstanceId: instanceId,
      proposalIds: [proposal.id],
      name: 'From the proposal',
    });
    projects.trackProject(project);

    expect(project).toMatchObject({
      name: 'From the proposal',
      processInstanceId: instanceId,
      stewards: [
        { id: setup.organization.profileId, acceptedAt: expect.any(String) },
      ],
    });

    const read = await caller.projects.get({ slug: project.slug });
    expect(read.proposals).toEqual([
      {
        id: proposal.id,
        profileId: proposal.profileId,
        title: `Selected 0 ${context.task.id}`,
      },
    ]);
    expect(read.process).toMatchObject({ id: instanceId });

    await vi.waitFor(() =>
      expect(mockCapture).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'project_created',
          properties: expect.objectContaining({
            project_id: project.id,
            process_instance_id: instanceId,
            proposal_count: 1,
          }),
        }),
      ),
    );
  });

  it('makes one project from several proposals in one call', async (context) => {
    const { projects, instanceId, selected, caller } =
      await createProcessWithSelection(context, { selectedCount: 2 });

    const project = await caller.projects.createFromProposals({
      processInstanceId: instanceId,
      proposalIds: selected.map(({ id }) => id),
      name: 'Combined',
    });
    projects.trackProject(project);

    const read = await caller.projects.get({ slug: project.slug });
    expect(read.proposals.map(({ id }) => id).sort()).toEqual(
      selected.map(({ id }) => id).sort(),
    );
  });

  it('answers 403 to a decision admin who may not create in the organization that runs the process', async (context) => {
    const { decisions, projects, instanceId, instanceProfileId, selected } =
      await createProcessWithSelection(context);
    const outsider = await projects.createUser();
    await decisions.grantProfileAccess(
      instanceProfileId,
      outsider.id,
      outsider.email ?? '',
    );
    const caller = await createAuthenticatedCaller(outsider.email ?? '');

    await expect(
      caller.projects.createFromProposals({
        processInstanceId: instanceId,
        proposalIds: [selectedProposal(selected).id],
        name: 'Refused',
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });

  it('answers 403 to an Admin of the organization who does not administer the decision', async (context) => {
    const { projects, setup, instanceId, selected } =
      await createProcessWithSelection(context);
    const organizationAdmin = await projects.createUser();
    await projects.addOrganizationMember({
      user: organizationAdmin,
      organizationId: setup.organization.id,
      role: 'Admin',
    });
    const caller = await createAuthenticatedCaller(
      organizationAdmin.email ?? '',
    );

    await expect(
      caller.projects.createFromProposals({
        processInstanceId: instanceId,
        proposalIds: [selectedProposal(selected).id],
        name: 'Refused',
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });

  it('answers 400 to a proposal that is not in the current selection, of another process, or merged into another', async (context) => {
    const { decisions, instanceId, selected, notSelected, caller } =
      await createProcessWithSelection(context, { selectedCount: 2 });
    const [kept, merged] = selected;

    if (!kept || !merged) {
      throw new Error('Two selected proposals expected');
    }

    const other = await decisions.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const otherProposal = await decisions.createProposal({
      userEmail: other.userEmail,
      processInstanceId: other.instance.instance.id,
      proposalData: { title: `Other ${context.task.id}` },
    });

    await db.insert(proposalRelationships).values({
      processInstanceId: instanceId,
      sourceProposalId: merged.id,
      targetProposalId: kept.id,
      relationshipType: ProposalRelationshipType.MERGED,
    });

    for (const proposalId of [notSelected.id, otherProposal.id, merged.id]) {
      await expect(
        caller.projects.createFromProposals({
          processInstanceId: instanceId,
          proposalIds: [proposalId],
          name: 'Refused',
        }),
      ).rejects.toMatchObject({ cause: { statusCode: 400 } });
    }
  });

  it('answers 409 to a second project from the same proposal, and frees the proposal once the project is deleted', async (context) => {
    const { projects, instanceId, selected, caller } =
      await createProcessWithSelection(context);
    const proposal = selectedProposal(selected);
    const input = {
      processInstanceId: instanceId,
      proposalIds: [proposal.id],
      name: 'Once',
    };

    const first = await caller.projects.createFromProposals(input);
    projects.trackProject(first);

    await expect(
      caller.projects.createFromProposals(input),
    ).rejects.toMatchObject({ cause: { statusCode: 409 } });

    await caller.projects.delete({ projectId: first.id });

    const links = await db.query.projectProposals.findMany({
      where: { proposalId: proposal.id },
    });
    expect(links).toEqual([]);

    const again = await caller.projects.createFromProposals(input);
    projects.trackProject(again);
    expect(again.id).not.toBe(first.id);
  });
});

describe.concurrent('projects.getProposalPrefill', () => {
  it('starts the details with the title, the body text and the place of the proposal', async (context) => {
    const { setup, instanceId, selected, caller } =
      await createProcessWithSelection(context);
    const proposal = selectedProposal(selected);
    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId: string;
    };
    mockCollab.setDocResponse(collaborationDocId, {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Fix the crossing.' }],
        },
      ],
    });

    const prefill = await caller.projects.getProposalPrefill({
      processInstanceId: instanceId,
      proposalIds: [proposal.id],
    });

    expect(prefill).toMatchObject({
      name: `Selected 0 ${context.task.id}`,
      location: { lat: 39.96, lng: -83, address: 'Main Street' },
      steward: { id: setup.organization.profileId },
      process: { name: setup.instance.instance.name },
    });
    expect(prefill.description).toContain('Fix the crossing.');
  });

  it('turns a legacy HTML description into plain text', async (context) => {
    const { instanceId, selected, caller } =
      await createProcessWithSelection(context);
    const proposal = selectedProposal(selected);

    await db
      .update(proposals)
      .set({
        proposalData: {
          title: `Selected 0 ${context.task.id}`,
          description:
            '<p>Build a stage.</p><p>For bands &amp; choirs.</p><script>alert(1)</script>',
        },
      })
      .where(eq(proposals.id, proposal.id));

    const prefill = await caller.projects.getProposalPrefill({
      processInstanceId: instanceId,
      proposalIds: [proposal.id],
    });

    expect(prefill.description).toBe(
      'Build a stage. For bands & choirs. alert(1)',
    );
  });

  it('gives the amount, the categories, the votes and the submitter of the proposal', async (context) => {
    const { instanceId, selected, caller } =
      await createProcessWithSelection(context);
    const proposal = selectedProposal(selected);
    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId: string;
    };
    mockCollab.setDocResponse(collaborationDocId, {
      type: 'doc',
      content: [],
    });

    await db
      .update(proposals)
      .set({
        proposalData: {
          title: `Selected 0 ${context.task.id}`,
          collaborationDocId,
          budget: { amount: 55000, currency: 'USD' },
          category: ['Education'],
        },
      })
      .where(eq(proposals.id, proposal.id));

    const prefill = await caller.projects.getProposalPrefill({
      processInstanceId: instanceId,
      proposalIds: [proposal.id],
    });

    const submitter = await db.query.proposals.findFirst({
      where: { id: proposal.id },
      columns: { id: true },
      with: { submittedBy: { columns: { name: true } } },
    });

    expect(prefill.proposal).toEqual({
      budget: { amount: 55000, currency: 'USD' },
      categories: ['Education'],
      voteCount: 0,
      submittedBy: { name: submitter?.submittedBy.name },
    });
  });

  it('leaves the votes out for a process whose result counted no voter', async (context) => {
    const { instanceId, selected, caller } =
      await createProcessWithSelection(context);

    await db
      .update(decisionProcessResults)
      .set({ voterCount: 0 })
      .where(eq(decisionProcessResults.processInstanceId, instanceId));

    const prefill = await caller.projects.getProposalPrefill({
      processInstanceId: instanceId,
      proposalIds: [selectedProposal(selected).id],
    });

    expect(prefill.proposal.voteCount).toBeNull();
  });

  it('answers 409 to a proposal that is already a project', async (context) => {
    const { projects, instanceId, selected, caller } =
      await createProcessWithSelection(context);
    const input = {
      processInstanceId: instanceId,
      proposalIds: [selectedProposal(selected).id],
    };
    const project = await caller.projects.createFromProposals({
      ...input,
      name: 'Once',
    });
    projects.trackProject(project);

    await expect(
      caller.projects.getProposalPrefill(input),
    ).rejects.toMatchObject({ cause: { statusCode: 409 } });
  });

  it('answers 403 to a caller who may not make the project', async (context) => {
    const { projects, instanceId, selected } =
      await createProcessWithSelection(context);
    const stranger = await projects.createUser();
    const caller = await createAuthenticatedCaller(stranger.email ?? '');

    await expect(
      caller.projects.getProposalPrefill({
        processInstanceId: instanceId,
        proposalIds: [selectedProposal(selected).id],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });
});

describe.concurrent('projects.listByProposals', () => {
  it('lists the project each proposal became, and tells who may create one', async (context) => {
    const {
      decisions,
      projects,
      instanceId,
      instanceProfileId,
      selected,
      caller,
    } = await createProcessWithSelection(context, { selectedCount: 2 });
    const [converted, open] = selected;

    if (!converted || !open) {
      throw new Error('Two selected proposals expected');
    }

    const project = await caller.projects.createFromProposals({
      processInstanceId: instanceId,
      proposalIds: [converted.id],
      name: 'Listed',
    });
    projects.trackProject(project);

    const proposalIds = [converted.id, open.id];
    const asAdmin = await caller.projects.listByProposals({
      processInstanceId: instanceId,
      proposalIds,
    });

    expect(asAdmin).toEqual({
      items: [
        {
          proposalId: converted.id,
          projectId: project.id,
          slug: project.slug,
          name: 'Listed',
        },
      ],
      canCreateProjects: true,
    });

    const reader: User = await projects.createUser();
    await decisions.grantProfileAccess(
      instanceProfileId,
      reader.id,
      reader.email ?? '',
      false,
    );
    const readerCaller = await createAuthenticatedCaller(reader.email ?? '');
    const asReader = await readerCaller.projects.listByProposals({
      processInstanceId: instanceId,
      proposalIds,
    });

    expect(asReader).toMatchObject({
      items: [{ proposalId: converted.id }],
      canCreateProjects: false,
    });
  });
});
