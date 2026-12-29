import { mockCollab } from '@op/collab/testing';
import { PROJECTS_FROM_PROPOSALS_MAX_COUNT } from '@op/common/client';
import { mockCapture } from '@op/common/testing/mocks/posthog';
import { and, db, eq, sql } from '@op/db/client';
import {
  ProfileRelationshipType,
  ProposalRelationshipType,
  decisionProcessResults,
  eventOutbox,
  profileRelationships,
  proposalRelationships,
  proposals,
} from '@op/db/schema';
import { Events } from '@op/events';
import type { User } from '@op/supabase/lib';
import { describe, expect, it, vi } from 'vitest';

import { createProcessWithSelection } from '../../test/helpers/processSelectionTestUtils';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

type Caller = Awaited<ReturnType<typeof createAuthenticatedCaller>>;

/** Makes one project through the list input. */
const createOneProject = async (
  caller: Caller,
  {
    processInstanceId,
    ...project
  }: { processInstanceId: string; proposalIds: string[]; name?: string },
) => {
  const { items } = await caller.projects.createFromProposals({
    processInstanceId,
    projects: [project],
  });
  const [created] = items;

  if (!created) {
    throw new Error('No project made');
  }

  return created;
};

const selectedProposal = <T>(selected: T[]): T => {
  const [first] = selected;

  if (!first) {
    throw new Error('No selected proposal');
  }

  return first;
};

/** Each project's stewards, in order, and whether each accepted. */
const stewardStates = (
  items: { stewards: { id: string; acceptedAt: string | null }[] }[],
) =>
  items.map(({ stewards }) =>
    stewards.map(({ id, acceptedAt }) => ({
      id,
      isAccepted: acceptedAt !== null,
    })),
  );

/** The organizations asked to steward the project, by its notification events. */
const askedStewardProfileIds = async (projectProfileId: string) => {
  const rows = await db
    .select({ payload: eventOutbox.payload })
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.projectStewardAsked.name),
        sql`${eventOutbox.payload}->>'projectProfileId' = ${projectProfileId}`,
      ),
    );

  return rows.map(({ payload }) =>
    isRecord(payload) ? payload.stewardProfileId : undefined,
  );
};

const onTestFinishedCleanAsks = (
  { onTestFinished }: { onTestFinished: (fn: () => Promise<void>) => void },
  stewardProfileId: string,
) =>
  onTestFinished(async () => {
    await db
      .delete(eventOutbox)
      .where(
        sql`${eventOutbox.payload}->>'stewardProfileId' = ${stewardProfileId}`,
      );
  });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

describe.concurrent('projects.createFromProposals', () => {
  it('makes one project from several proposals in one call', async (context) => {
    const { projects, instanceId, selected, caller } =
      await createProcessWithSelection(context, { selectedCount: 2 });

    const project = await createOneProject(caller, {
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
        projects: [
          { proposalIds: [selectedProposal(selected).id], name: 'Refused' },
        ],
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
        projects: [
          { proposalIds: [selectedProposal(selected).id], name: 'Refused' },
        ],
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
          projects: [{ proposalIds: [proposalId], name: 'Refused' }],
        }),
      ).rejects.toMatchObject({ cause: { statusCode: 400 } });
    }
  });

  it('makes two projects from the same proposal, and keeps the other link once one project is deleted', async (context) => {
    const { projects, instanceId, selected, caller } =
      await createProcessWithSelection(context);
    const proposal = selectedProposal(selected);
    const input = {
      processInstanceId: instanceId,
      proposalIds: [proposal.id],
      name: 'Twice',
    };

    const first = await createOneProject(caller, input);
    projects.trackProject(first);
    const second = await createOneProject(caller, input);
    projects.trackProject(second);

    expect(second.id).not.toBe(first.id);

    await caller.projects.delete({ projectId: first.id });

    const links = await db.query.projectProposals.findMany({
      where: { proposalId: proposal.id },
      columns: { projectId: true },
    });
    expect(links).toEqual([{ projectId: second.id }]);
  });

  it('makes no project when one entry has a proposal outside the selection', async (context) => {
    const { instanceId, selected, notSelected, caller } =
      await createProcessWithSelection(context);

    await expect(
      caller.projects.createFromProposals({
        processInstanceId: instanceId,
        projects: [
          { proposalIds: [selectedProposal(selected).id], name: 'Rolled back' },
          { proposalIds: [notSelected.id], name: 'Refused' },
        ],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });

    const links = await db.query.projectProposals.findMany({
      where: { processInstanceId: instanceId },
    });
    expect(links).toEqual([]);
  });

  it(`answers 400 to more than ${PROJECTS_FROM_PROPOSALS_MAX_COUNT} projects`, async (context) => {
    const { instanceId, selected, caller } =
      await createProcessWithSelection(context);
    const proposalIds = [selectedProposal(selected).id];

    await expect(
      caller.projects.createFromProposals({
        processInstanceId: instanceId,
        projects: Array.from(
          { length: PROJECTS_FROM_PROPOSALS_MAX_COUNT + 1 },
          () => ({ proposalIds }),
        ),
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

// Not concurrent: the global beforeEach clears the PostHog capture mock when
// a concurrent test starts, which can drop the captures these tests wait for.
describe('projects.createFromProposals events', () => {
  it('makes a project from a selected proposal, stewarded by the organization that runs the process', async (context) => {
    const { projects, setup, instanceId, selected, caller } =
      await createProcessWithSelection(context);
    const proposal = selectedProposal(selected);

    const project = await createOneProject(caller, {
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

  it('makes one project per entry in one call, each starting from its first proposal', async (context) => {
    const { projects, instanceId, selected, caller } =
      await createProcessWithSelection(context, { selectedCount: 3 });
    const [first, second, third] = selected;

    if (!first || !second || !third) {
      throw new Error('Three selected proposals expected');
    }

    const { items } = await caller.projects.createFromProposals({
      processInstanceId: instanceId,
      projects: [
        { proposalIds: [first.id] },
        { proposalIds: [second.id], name: 'Renamed', location: null },
        { proposalIds: [third.id, first.id] },
      ],
    });
    items.forEach((project) => projects.trackProject(project));

    expect(items.map(({ name }) => name)).toEqual([
      `Selected 0 ${context.task.id}`,
      'Renamed',
      `Selected 2 ${context.task.id}`,
    ]);

    const [read, renamed, combined] = await Promise.all(
      items.map(({ slug }) => caller.projects.get({ slug })),
    );
    expect(read?.location).toMatchObject({ address: 'Main Street' });
    expect(renamed?.location).toBeNull();
    expect(combined?.proposals.map(({ id }) => id).sort()).toEqual(
      [third.id, first.id].sort(),
    );

    const listed = await caller.projects.list({
      processInstanceIds: [instanceId],
    });
    expect(
      items.map(
        (project) =>
          listed.items.find(({ id }) => id === project.id)?.proposalCount,
      ),
    ).toEqual([1, 1, 2]);

    await vi.waitFor(() =>
      expect(
        mockCapture.mock.calls.filter(
          ([event]) =>
            event.event === 'project_created' &&
            event.properties?.process_instance_id === instanceId,
        ),
      ).toHaveLength(3),
    );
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

  it('gives the organization of each proposal that a person submitted as one', async (context) => {
    const { projects, instanceId, selected, caller, personProfileId } =
      await createProcessWithSelection(context, { selectedCount: 2 });
    const [asOrganization, asPerson] = selected;
    const submitter = await projects.createStewardOrganization();

    if (!asOrganization || !asPerson) {
      throw new Error('Two selected proposals expected');
    }

    await Promise.all([
      db
        .update(proposals)
        .set({ submittedByProfileId: submitter.profileId })
        .where(eq(proposals.id, asOrganization.id)),
      db
        .update(proposals)
        .set({ submittedByProfileId: personProfileId })
        .where(eq(proposals.id, asPerson.id)),
    ]);

    const prefill = await caller.projects.getProposalPrefill({
      processInstanceId: instanceId,
      proposalIds: [asOrganization.id, asPerson.id],
    });

    expect(prefill.submitterOrganizations).toEqual([
      {
        proposalId: asOrganization.id,
        organization: expect.objectContaining({ id: submitter.profileId }),
      },
    ]);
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

  it('starts the details of a proposal that is already in a project', async (context) => {
    const { projects, instanceId, selected, caller } =
      await createProcessWithSelection(context);
    const input = {
      processInstanceId: instanceId,
      proposalIds: [selectedProposal(selected).id],
    };
    const project = await createOneProject(caller, { ...input, name: 'Once' });
    projects.trackProject(project);

    await expect(
      caller.projects.getProposalPrefill(input),
    ).resolves.toMatchObject({ name: `Selected 0 ${context.task.id}` });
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
  it('lists the projects of each proposal, newest first, and tells who may create one', async (context) => {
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

    const project = await createOneProject(caller, {
      processInstanceId: instanceId,
      proposalIds: [converted.id],
      name: 'Listed',
    });
    projects.trackProject(project);
    await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
    });
    const newer = await createOneProject(caller, {
      processInstanceId: instanceId,
      proposalIds: [converted.id],
      name: 'Listed again',
    });
    projects.trackProject(newer);

    const proposalIds = [converted.id, open.id];
    const asAdmin = await caller.projects.listByProposals({
      processInstanceId: instanceId,
      proposalIds,
    });

    expect(asAdmin).toEqual({
      items: [
        {
          proposalId: converted.id,
          projectId: newer.id,
          slug: newer.slug,
          name: 'Listed again',
          status: {
            id: 'not_started',
            label: null,
            kind: 'not_started',
            color: null,
          },
          onHold: false,
        },
        {
          proposalId: converted.id,
          projectId: project.id,
          slug: project.slug,
          name: 'Listed',
          status: {
            id: 'in_progress',
            label: null,
            kind: 'in_progress',
            color: null,
          },
          onHold: false,
        },
      ],
      canCreateProjects: true,
      processProjectCount: 2,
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
      items: [{ proposalId: converted.id }, { proposalId: converted.id }],
      canCreateProjects: false,
      processProjectCount: 2,
    });

    // The Projects tab reads the count without proposals.
    await expect(
      readerCaller.projects.listByProposals({
        processInstanceId: instanceId,
        proposalIds: [],
      }),
    ).resolves.toEqual({
      items: [],
      canCreateProjects: false,
      processProjectCount: 2,
    });
  });
});

describe.concurrent('projects.createFromProposals for a process a person runs', () => {
  it('makes the project with the organizations the caller picks', async (context) => {
    const { projects, setup, instanceId, selected, caller } =
      await createProcessWithSelection(context, { runBy: 'individual' });

    const { items } = await caller.projects.createFromProposals({
      processInstanceId: instanceId,
      stewardProfileIds: [setup.organization.profileId],
      projects: [{ proposalIds: [selectedProposal(selected).id] }],
    });
    items.forEach((project) => projects.trackProject(project));

    expect(items).toEqual([
      expect.objectContaining({
        stewards: [
          expect.objectContaining({
            id: setup.organization.profileId,
            acceptedAt: expect.any(String),
          }),
        ],
      }),
    ]);

    const [project] = items;
    const read = await caller.projects.get({ slug: project?.slug ?? '' });
    expect(read.process).toMatchObject({ isRunByOrganization: false });
  });

  it('answers 400 when the caller picks no organization', async (context) => {
    const { instanceId, selected, caller } = await createProcessWithSelection(
      context,
      { runBy: 'individual' },
    );

    await expect(
      caller.projects.createFromProposals({
        processInstanceId: instanceId,
        projects: [{ proposalIds: [selectedProposal(selected).id] }],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });
  });

  it('asks an organization the caller may not create in, and answers 400 when no steward is accepted', async (context) => {
    const { projects, setup, instanceId, selected, caller } =
      await createProcessWithSelection(context, { runBy: 'individual' });
    const other = await projects.createStewardOrganization();
    const proposalIds = [selectedProposal(selected).id];
    onTestFinishedCleanAsks(context, other.profileId);

    await expect(
      caller.projects.createFromProposals({
        processInstanceId: instanceId,
        stewardProfileIds: [other.profileId],
        projects: [{ proposalIds }],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });

    const { items } = await caller.projects.createFromProposals({
      processInstanceId: instanceId,
      stewardProfileIds: [setup.organization.profileId, other.profileId],
      projects: [{ proposalIds }],
    });
    items.forEach((project) => projects.trackProject(project));

    expect(stewardStates(items)).toEqual([
      [
        { id: setup.organization.profileId, isAccepted: true },
        { id: other.profileId, isAccepted: false },
      ],
    ]);
  });

  it('offers the create and leaves the steward of the prefill empty', async (context) => {
    const { instanceId, selected, caller } = await createProcessWithSelection(
      context,
      { runBy: 'individual' },
    );
    const proposalIds = [selectedProposal(selected).id];

    await expect(
      caller.projects.listByProposals({
        processInstanceId: instanceId,
        proposalIds,
      }),
    ).resolves.toMatchObject({ canCreateProjects: true });
    await expect(
      caller.projects.getProposalPrefill({
        processInstanceId: instanceId,
        proposalIds,
      }),
    ).resolves.toMatchObject({ steward: null });
  });

  it('does not offer the create to a decision admin with no organization to create in', async (context) => {
    const { decisions, projects, instanceId, instanceProfileId, selected } =
      await createProcessWithSelection(context, { runBy: 'individual' });
    const admin = await projects.createUser();
    await decisions.grantProfileAccess(
      instanceProfileId,
      admin.id,
      admin.email ?? '',
    );
    const caller = await createAuthenticatedCaller(admin.email ?? '');

    await expect(
      caller.projects.listByProposals({
        processInstanceId: instanceId,
        proposalIds: [selectedProposal(selected).id],
      }),
    ).resolves.toMatchObject({ canCreateProjects: false });
  });
});

describe.concurrent('projects.createFromProposals for a process an organization runs', () => {
  it('reads the process as run by an organization', async (context) => {
    const { projects, instanceId, selected, caller } =
      await createProcessWithSelection(context);

    const project = await createOneProject(caller, {
      processInstanceId: instanceId,
      proposalIds: [selectedProposal(selected).id],
    });
    projects.trackProject(project);

    const read = await caller.projects.get({ slug: project.slug });
    expect(read.process).toMatchObject({ isRunByOrganization: true });
  });

  it('adds the listed organizations beside it: one the caller may create in at once, any other asked', async (context) => {
    const { projects, setup, instanceId, selected, caller } =
      await createProcessWithSelection(context);
    const [own, other] = await Promise.all([
      projects.createStewardOrganization(),
      projects.createStewardOrganization(),
    ]);
    await projects.addOrganizationMember({
      user: setup.user,
      organizationId: own.organizationId,
      role: 'Admin',
    });
    onTestFinishedCleanAsks(context, other.profileId);

    const { items } = await caller.projects.createFromProposals({
      processInstanceId: instanceId,
      stewardProfileIds: [
        setup.organization.profileId,
        own.profileId,
        other.profileId,
      ],
      projects: [{ proposalIds: [selectedProposal(selected).id] }],
    });
    items.forEach((project) => projects.trackProject(project));
    const [project] = items;

    // Links accepted in the same instant have no set order.
    const [states] = stewardStates(items);
    expect(states).toHaveLength(3);
    expect(states).toEqual(
      expect.arrayContaining([
        { id: setup.organization.profileId, isAccepted: true },
        { id: own.profileId, isAccepted: true },
        { id: other.profileId, isAccepted: false },
      ]),
    );
    await expect(
      askedStewardProfileIds(project?.profileId ?? ''),
    ).resolves.toEqual([other.profileId]);

    // The ask gives the other organization nothing yet.
    const otherCaller = await createAuthenticatedCaller(
      other.admin.email ?? '',
    );
    await expect(
      otherCaller.projects.update({ projectId: project?.id ?? '', name: 'x' }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });

  it('gives each project its own stewards beside the shared ones', async (context) => {
    const { projects, instanceId, selected, setup, caller } =
      await createProcessWithSelection(context, { selectedCount: 2 });
    const [first, second] = selected;
    const [firstSubmitter, secondSubmitter] = await Promise.all([
      projects.createStewardOrganization(),
      projects.createStewardOrganization(),
    ]);

    if (!first || !second) {
      throw new Error('Two selected proposals expected');
    }

    onTestFinishedCleanAsks(context, firstSubmitter.profileId);
    onTestFinishedCleanAsks(context, secondSubmitter.profileId);

    const { items } = await caller.projects.createFromProposals({
      processInstanceId: instanceId,
      projects: [
        {
          proposalIds: [first.id],
          stewardProfileIds: [firstSubmitter.profileId],
        },
        {
          proposalIds: [second.id],
          stewardProfileIds: [secondSubmitter.profileId],
        },
      ],
    });
    items.forEach((project) => projects.trackProject(project));

    expect(stewardStates(items)).toEqual([
      [
        { id: setup.organization.profileId, isAccepted: true },
        { id: firstSubmitter.profileId, isAccepted: false },
      ],
      [
        { id: setup.organization.profileId, isAccepted: true },
        { id: secondSubmitter.profileId, isAccepted: false },
      ],
    ]);
    await expect(
      askedStewardProfileIds(items[1]?.profileId ?? ''),
    ).resolves.toEqual([secondSubmitter.profileId]);
  });

  it('makes no project when a listed profile is not an organization', async (context) => {
    const { instanceId, selected, caller, personProfileId } =
      await createProcessWithSelection(context);

    await expect(
      caller.projects.createFromProposals({
        processInstanceId: instanceId,
        projects: [
          {
            proposalIds: [selectedProposal(selected).id],
            stewardProfileIds: [personProfileId],
          },
        ],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
  });
});

describe.concurrent('projects.createFromProposals followers', () => {
  /** Makes each profile follow each proposal. */
  const follow = async ({
    followerProfileIds,
    proposalProfileIds,
  }: {
    followerProfileIds: string[];
    proposalProfileIds: string[];
  }) => {
    await db.insert(profileRelationships).values(
      followerProfileIds.flatMap((sourceProfileId) =>
        proposalProfileIds.map((targetProfileId) => ({
          sourceProfileId,
          targetProfileId,
          relationshipType: ProfileRelationshipType.FOLLOWING,
          pending: false,
        })),
      ),
    );
  };

  const getFollowerProfileIds = async (projectProfileId: string) => {
    const rows = await db.query.profileRelationships.findMany({
      where: {
        targetProfileId: projectProfileId,
        relationshipType: ProfileRelationshipType.FOLLOWING,
      },
      columns: { sourceProfileId: true },
    });

    return rows.map(({ sourceProfileId }) => sourceProfileId).sort();
  };

  it('makes the followers of the proposal follow the project, the creator once', async (context) => {
    const { projects, instanceId, selected, caller, personProfileId } =
      await createProcessWithSelection(context);
    const proposal = selectedProposal(selected);
    const follower = await projects.createStewardOrganization();
    await follow({
      followerProfileIds: [follower.profileId, personProfileId],
      proposalProfileIds: [proposal.profileId],
    });

    const prefill = await caller.projects.getProposalPrefill({
      processInstanceId: instanceId,
      proposalIds: [proposal.id],
    });
    expect(prefill.followerCount).toBe(2);

    const project = await createOneProject(caller, {
      processInstanceId: instanceId,
      proposalIds: [proposal.id],
    });
    projects.trackProject(project);

    expect(await getFollowerProfileIds(project.profileId)).toEqual(
      [follower.profileId, personProfileId].sort(),
    );
    expect(mockCapture).not.toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'project_followed',
        properties: expect.objectContaining({ project_id: project.id }),
      }),
    );
  });

  it('makes the followers of every proposal follow a combined project, once each', async (context) => {
    const { projects, instanceId, selected, caller } =
      await createProcessWithSelection(context, { selectedCount: 2 });
    const [first, second] = selected;

    if (!first || !second) {
      throw new Error('Two selected proposals expected');
    }

    const [ofFirst, ofSecond, ofBoth] = await Promise.all([
      projects.createStewardOrganization(),
      projects.createStewardOrganization(),
      projects.createStewardOrganization(),
    ]);
    await follow({
      followerProfileIds: [ofFirst.profileId],
      proposalProfileIds: [first.profileId],
    });
    await follow({
      followerProfileIds: [ofSecond.profileId],
      proposalProfileIds: [second.profileId],
    });
    await follow({
      followerProfileIds: [ofBoth.profileId],
      proposalProfileIds: [first.profileId, second.profileId],
    });
    const proposalIds = [second.id, first.id];

    const prefill = await caller.projects.getProposalPrefill({
      processInstanceId: instanceId,
      proposalIds,
    });
    expect(prefill.followerCount).toBe(3);

    const project = await createOneProject(caller, {
      processInstanceId: instanceId,
      proposalIds,
      name: 'Combined',
    });
    projects.trackProject(project);

    expect(await getFollowerProfileIds(project.profileId)).toEqual(
      [ofFirst.profileId, ofSecond.profileId, ofBoth.profileId].sort(),
    );

    const read = await caller.projects.get({ slug: project.slug });
    expect(read.proposals.map(({ id }) => id)).toEqual(proposalIds);
  });
});
