import {
  TestDecisionsDataManager,
  TestProjectsDataManager,
} from '@op/common/testing';
import { db, eq, inArray } from '@op/db/client';
import {
  ProposalStatus,
  Visibility,
  decisionProcessResultSelections,
  decisionProcessResults,
  decisionsVoteProposals,
  decisionsVoteSubmissions,
  processInstances,
  proposals,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { describe, expect, it } from 'vitest';

import { createAuthenticatedCaller } from '../../test/supabase-utils';

type TestContext = {
  task: { id: string };
  onTestFinished: (fn: () => Promise<void> | void) => void;
};

const SUBMITTED_AT = '2026-01-05T10:00:00.000Z';
const SELECTED_AT = '2026-02-10T10:00:00.000Z';

const callerFor = (user: Pick<User, 'email'>) => {
  if (!user.email) {
    throw new Error('The user has no email');
  }
  return createAuthenticatedCaller(user.email);
};

/**
 * A process its organization runs, with `selectedCount` proposals submitted
 * by the setup user before a successful results run selected them. The setup
 * user is an Admin of the organization and of the process.
 */
const createProcessWithSelection = async (
  { task, onTestFinished }: TestContext,
  { selectedCount }: { selectedCount: number },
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
    Array.from({ length: selectedCount }, (_, index) =>
      decisions.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Selected ${index} ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      }),
    ),
  );
  await db
    .update(proposals)
    .set({ createdAt: SUBMITTED_AT })
    .where(
      inArray(
        proposals.id,
        selected.map(({ id }) => id),
      ),
    );

  const [result] = await db
    .insert(decisionProcessResults)
    .values({
      processInstanceId: instanceId,
      success: true,
      executedAt: SELECTED_AT,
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

  const caller = await callerFor(setup.user);

  /** Adds one vote for each proposal, from a new member of the organization. */
  const vote = async (proposalIds: string[]) => {
    const voter = await decisions.createMemberUser({
      organization: setup.organization,
    });
    const [submission] = await db
      .insert(decisionsVoteSubmissions)
      .values({
        processInstanceId: instanceId,
        submittedByProfileId: voter.profileId,
        voteData: {
          schemaVersion: '1.0.0',
          schemaType: 'simple',
          submissionMetadata: { timestamp: SELECTED_AT },
          validationSignature: 'test-signature',
        },
      })
      .returning();

    if (!submission) {
      throw new Error('Failed to insert a vote');
    }

    await db.insert(decisionsVoteProposals).values(
      proposalIds.map((proposalId) => ({
        voteSubmissionId: submission.id,
        proposalId,
      })),
    );

    return voter;
  };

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

  return {
    decisions,
    projects,
    setup,
    instanceId,
    selected,
    caller,
    vote,
    createProject,
  };
};

const firstOf = <T>(items: T[]): T => {
  const [first] = items;

  if (!first) {
    throw new Error('No item');
  }

  return first;
};

describe.concurrent('projects.listHistory for a project made from proposals', () => {
  it('tells when the proposal was submitted and by whom, and when it was selected with its votes, after the creation', async (context) => {
    const { selected, caller, vote, createProject } =
      await createProcessWithSelection(context, { selectedCount: 1 });
    const proposal = firstOf(selected);
    const { submittedByProfileId } = await db.query.proposals
      .findFirst({
        where: { id: proposal.id },
        columns: { submittedByProfileId: true },
      })
      .then((row) => {
        if (!row) {
          throw new Error('Seed failed: no proposal');
        }
        return row;
      });
    await vote([proposal.id]);
    await vote([proposal.id]);
    const project = await createProject([proposal.id]);

    const { items } = await caller.projects.listHistory({
      projectId: project.id,
      limit: 100,
    });

    expect(
      items.map(({ type, occurredAt, profile, proposalId, voteCount }) => ({
        type,
        occurredAt: new Date(occurredAt).toISOString(),
        profileId: profile?.id ?? null,
        proposalId,
        voteCount,
      })),
    ).toEqual([
      expect.objectContaining({ type: 'created', proposalId: null }),
      {
        type: 'proposal_selected',
        occurredAt: SELECTED_AT,
        profileId: null,
        proposalId: proposal.id,
        voteCount: 2,
      },
      {
        type: 'proposal_submitted',
        occurredAt: SUBMITTED_AT,
        profileId: submittedByProfileId,
        proposalId: proposal.id,
        voteCount: null,
      },
    ]);
  });

  it('tells each proposal of a combined project on its submitted row, with its votes', async (context) => {
    const { selected, caller, vote, createProject } =
      await createProcessWithSelection(context, { selectedCount: 2 });
    const [first, second] = selected;
    if (!first || !second) {
      throw new Error('Seed failed: two proposals expected');
    }
    await vote([first.id, second.id]);
    await vote([first.id]);
    const project = await createProject([first.id, second.id]);

    const { items } = await caller.projects.listHistory({
      projectId: project.id,
      limit: 100,
    });
    const proposalRows = items.filter(({ type }) => type !== 'created');

    expect(proposalRows).toHaveLength(2);
    expect(
      Object.fromEntries(
        proposalRows.map(({ type, proposalId, voteCount }) => [
          proposalId,
          { type, voteCount },
        ]),
      ),
    ).toEqual({
      [first.id]: { type: 'proposal_submitted', voteCount: 2 },
      [second.id]: { type: 'proposal_submitted', voteCount: 1 },
    });
  });

  it('hides the submitter of a hidden proposal from a member who could not open it, but not from an admin of the process', async (context) => {
    const { decisions, setup, selected, caller, createProject } =
      await createProcessWithSelection(context, { selectedCount: 1 });
    const proposal = firstOf(selected);
    const project = await createProject([proposal.id]);
    await db
      .update(proposals)
      .set({ visibility: Visibility.HIDDEN })
      .where(eq(proposals.id, proposal.id));
    const member = await decisions.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });

    const submittedProfile = async (reader: typeof caller) => {
      const { items } = await reader.projects.listHistory({
        projectId: project.id,
        limit: 100,
      });

      return items.find(({ type }) => type === 'proposal_submitted')?.profile;
    };

    expect(await submittedProfile(caller)).toMatchObject({
      isAnonymous: false,
    });
    expect(await submittedProfile(await callerFor(member))).toBeNull();
  });

  it('hides the submitter from a caller who cannot read the process', async (context) => {
    const { projects, selected, createProject } =
      await createProcessWithSelection(context, { selectedCount: 1 });
    const project = await createProject([firstOf(selected).id]);
    const outsider = await projects.createStewardOrganization();

    const { items } = await (
      await callerFor(outsider.admin)
    ).projects.listHistory({ projectId: project.id, limit: 100 });

    expect(items.find(({ type }) => type === 'proposal_submitted')).toEqual(
      expect.objectContaining({ profile: null }),
    );
  });

  it('pages through the proposal rows, older than the creation, with no duplicate and no gap', async (context) => {
    const { selected, caller, createProject } =
      await createProcessWithSelection(context, { selectedCount: 1 });
    const project = await createProject([firstOf(selected).id]);

    const all = await caller.projects.listHistory({
      projectId: project.id,
      limit: 100,
    });
    const paged: string[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof caller.projects.listHistory>> =
        await caller.projects.listHistory({
          projectId: project.id,
          limit: 1,
          cursor,
        });
      paged.push(...page.items.map(({ id }) => id));
      cursor = page.next;
    } while (cursor);

    expect(all.items.map(({ type }) => type)).toEqual([
      'created',
      'proposal_selected',
      'proposal_submitted',
    ]);
    expect(paged).toEqual(all.items.map(({ id }) => id));
  });
});
