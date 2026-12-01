import { mockCollab } from '@op/collab/testing';
import { getInstancePhases, parseProposalData } from '@op/common';
import {
  TestDecisionsDataManager,
  TestReviewsDataManager,
  createDevelopPhaseSetup,
  createDevelopProposalsMember,
  createRevisionRequest,
  syncPhaseRows,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  ProposalReviewAssignmentStatus,
  ProposalReviewRequestState,
  ProposalStatus,
  Visibility,
  processInstances,
} from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating/decision';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

/** Rewrites the instance's phase list. */
async function updateInstancePhases(
  processInstanceId: string,
  update: (
    phases: ReturnType<typeof getInstancePhases>,
    currentStateId: string | null,
  ) => unknown[],
): Promise<void> {
  const instanceRecord = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
  });

  if (!instanceRecord) {
    throw new Error(`Instance ${processInstanceId} not found`);
  }

  const { instanceData } = instanceRecord;

  if (instanceData === null || typeof instanceData !== 'object') {
    throw new Error(`Instance ${processInstanceId} has no instanceData`);
  }

  const phases = update(
    getInstancePhases(instanceData),
    instanceRecord.currentStateId,
  );

  await db
    .update(processInstances)
    .set({ instanceData: { ...instanceData, phases } })
    .where(eq(processInstances.id, processInstanceId));
  await syncPhaseRows(processInstanceId);
}

/** Sets the "Proposal editing" rule on the instance's current phase. */
async function setProposalEditingRule(
  processInstanceId: string,
  edit: boolean,
): Promise<void> {
  await updateInstancePhases(processInstanceId, (phases, currentStateId) =>
    phases.map((phase) =>
      phase.phaseId === currentStateId
        ? {
            ...phase,
            rules: {
              ...phase.rules,
              proposals: { ...phase.rules?.proposals, edit },
            },
          }
        : phase,
    ),
  );
}

describe.concurrent('updateProposal visibility', () => {
  it('should allow admin to hide a proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a proposal via router
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal', description: 'A test' },
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Admin should be able to hide the proposal
    const result = await caller.decision.updateProposal({
      proposalId: proposal.id,
      data: { visibility: Visibility.HIDDEN },
    });

    expect(result.visibility).toBe(Visibility.HIDDEN);
  });

  it('should allow admin to unhide a proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a proposal via router
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal', description: 'A test' },
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // First hide it
    await caller.decision.updateProposal({
      proposalId: proposal.id,
      data: { visibility: Visibility.HIDDEN },
    });

    // Then unhide it
    const result = await caller.decision.updateProposal({
      proposalId: proposal.id,
      data: { visibility: Visibility.VISIBLE },
    });

    expect(result.visibility).toBe(Visibility.VISIBLE);
  });

  it('should not allow non-admin to change visibility', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a proposal as the admin via router
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal', description: 'A test' },
    });

    // Create a non-admin member user with proper setup
    const memberUser = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    const nonAdminCaller = await createAuthenticatedCaller(memberUser.email);

    // Non-admin should NOT be able to hide the proposal
    await expect(
      nonAdminCaller.decision.updateProposal({
        proposalId: proposal.id,
        data: { visibility: Visibility.HIDDEN },
      }),
    ).rejects.toMatchObject({
      cause: { statusCode: 403 },
    });
  });

  it("should not allow a proposal's author to change its visibility", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const author = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const [proposal, authorCaller] = await Promise.all([
      testData.createProposal({
        userEmail: author.email,
        processInstanceId: setup.instance.instance.id,
        proposalData: { title: 'Author Proposal' },
        status: ProposalStatus.SUBMITTED,
      }),
      createAuthenticatedCaller(author.email),
    ]);

    await expect(
      authorCaller.decision.updateProposal({
        proposalId: proposal.id,
        data: { visibility: Visibility.HIDDEN },
      }),
    ).rejects.toMatchObject({
      cause: { statusCode: 403 },
    });

    const row = await db.query.proposals.findFirst({
      where: { id: proposal.id },
      columns: { visibility: true },
    });
    expect(row?.visibility).toBe(Visibility.VISIBLE);
  });

  it('should filter hidden proposals from listProposals for non-admins', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create two proposals via router
    const visibleProposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Visible Proposal' },
    });

    const hiddenProposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Hidden Proposal' },
    });

    const adminCaller = await createAuthenticatedCaller(setup.userEmail);

    // Submit both proposals first (drafts are only visible to proposal-level access holders)
    await Promise.all([
      adminCaller.decision.submitProposal({
        proposalId: visibleProposal.id,
      }),
      adminCaller.decision.submitProposal({
        proposalId: hiddenProposal.id,
      }),
    ]);

    // Admin hides one proposal
    await adminCaller.decision.updateProposal({
      proposalId: hiddenProposal.id,
      data: { visibility: Visibility.HIDDEN },
    });

    // Create a non-admin member user with proper setup
    const memberUser = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    const nonAdminCaller = await createAuthenticatedCaller(memberUser.email);

    // Non-admin should only see the visible proposal
    const result = await nonAdminCaller.decision.listProposals({
      processInstanceId: instance.instance.id,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.id).toBe(visibleProposal.id);
  });

  it('should allow proposal owner to see their own hidden proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a non-admin member user who will submit a proposal
    const submitter = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    // Submitter creates a proposal via router
    const proposal = await testData.createProposal({
      userEmail: submitter.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'My Proposal', description: 'A test' },
    });

    // Admin hides the proposal
    const adminCaller = await createAuthenticatedCaller(setup.userEmail);
    await adminCaller.decision.updateProposal({
      proposalId: proposal.id,
      data: { visibility: Visibility.HIDDEN },
    });

    // Submitter should still be able to see their own hidden proposal
    const submitterCaller = await createAuthenticatedCaller(submitter.email);
    const result = await submitterCaller.decision.listProposals({
      processInstanceId: instance.instance.id,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.id).toBe(proposal.id);
    expect(result.items[0]?.visibility).toBe(Visibility.HIDDEN);
  });

  it('should allow admin to see all proposals including hidden ones', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create two proposals via router
    await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Visible Proposal', description: 'A test' },
    });

    const hiddenProposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Hidden Proposal', description: 'A test' },
    });

    const adminCaller = await createAuthenticatedCaller(setup.userEmail);

    // Admin hides one proposal
    await adminCaller.decision.updateProposal({
      proposalId: hiddenProposal.id,
      data: { visibility: Visibility.HIDDEN },
    });

    // Admin should see both proposals
    const result = await adminCaller.decision.listProposals({
      processInstanceId: instance.instance.id,
    });

    expect(result.items).toHaveLength(2);
    expect(result.canManageProposals).toBe(true);
  });
});

describe.concurrent('updateProposal status', () => {
  it('should allow admin to update proposal status to evaluation statuses', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal', description: 'A test' },
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Admin should be able to update status to SHORTLISTED
    const result = await caller.decision.updateProposal({
      proposalId: proposal.id,
      data: { status: ProposalStatus.SHORTLISTED },
    });

    expect(result.status).toBe(ProposalStatus.SHORTLISTED);
  });

  it('should allow admin to update proposal status', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal', description: 'A test' },
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.updateProposal({
      proposalId: proposal.id,
      data: { status: ProposalStatus.APPROVED },
    });
    expect(result.status).toBe(ProposalStatus.APPROVED);
  });

  it('should not allow non-admin to change proposal status', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal', description: 'A test' },
    });

    const memberUser = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    const nonAdminCaller = await createAuthenticatedCaller(memberUser.email);

    // Non-admin should NOT be able to change status
    await expect(
      nonAdminCaller.decision.updateProposal({
        proposalId: proposal.id,
        data: { status: ProposalStatus.SHORTLISTED },
      }),
    ).rejects.toMatchObject({
      cause: { statusCode: 403 },
    });
  });

  it('should reject invalid status values like draft or submitted', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal', description: 'A test' },
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Should reject draft status (use submitProposal endpoint instead)
    await expect(
      caller.decision.updateProposal({
        proposalId: proposal.id,
        data: { status: ProposalStatus.DRAFT as never },
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });

    // Should reject submitted status (use submitProposal endpoint instead)
    await expect(
      caller.decision.updateProposal({
        proposalId: proposal.id,
        data: { status: ProposalStatus.SUBMITTED as never },
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('should allow updating both status and visibility together', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal', description: 'A test' },
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.updateProposal({
      proposalId: proposal.id,
      data: {
        status: ProposalStatus.REJECTED,
        visibility: Visibility.HIDDEN,
      },
    });

    expect(result.status).toBe(ProposalStatus.REJECTED);
    expect(result.visibility).toBe(Visibility.HIDDEN);
  });
});

describe.concurrent('updateProposal post-submission editing rule', () => {
  it('should reject an author editing their submitted proposal when the phase disables editing', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const author = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    const proposal = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Submitted Proposal' },
      status: ProposalStatus.SUBMITTED,
    });

    await setProposalEditingRule(instance.instance.id, false);

    const authorCaller = await createAuthenticatedCaller(author.email);

    await expect(
      authorCaller.decision.updateProposal({
        proposalId: proposal.id,
        data: { title: 'Edited After Submission' },
      }),
    ).rejects.toMatchObject({
      cause: { statusCode: 403 },
    });
  });

  it('should allow an author to edit their submitted proposal when the phase enables editing', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const author = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    const proposal = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Submitted Proposal' },
      status: ProposalStatus.SUBMITTED,
    });

    await setProposalEditingRule(instance.instance.id, true);

    const authorCaller = await createAuthenticatedCaller(author.email);

    const result = await authorCaller.decision.updateProposal({
      proposalId: proposal.id,
      data: { title: 'Edited After Submission' },
    });

    expect(result.profile.name).toBe('Edited After Submission');
  });

  it('should still allow an author to edit their draft when the phase disables editing', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const author = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    const proposal = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Draft Proposal' },
    });

    await setProposalEditingRule(instance.instance.id, false);

    const authorCaller = await createAuthenticatedCaller(author.email);

    const result = await authorCaller.decision.updateProposal({
      proposalId: proposal.id,
      data: { title: 'Edited Draft' },
    });

    expect(result.profile.name).toBe('Edited Draft');
  });

  it('should still allow an instance admin to edit a submitted proposal when the phase disables editing', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Submitted Proposal' },
      status: ProposalStatus.SUBMITTED,
    });

    await setProposalEditingRule(instance.instance.id, false);

    const adminCaller = await createAuthenticatedCaller(setup.userEmail);

    const result = await adminCaller.decision.updateProposal({
      proposalId: proposal.id,
      data: { title: 'Admin Edit' },
    });

    expect(result.profile.name).toBe('Admin Edit');
  });

  it('should allow an author with an open revision request to edit while editing is disabled', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);

    const created = await testData.createReviewAssignment({
      title: 'Needs Budget Detail',
      status: ProposalReviewAssignmentStatus.AWAITING_AUTHOR_REVISION,
    });

    await createRevisionRequest({
      assignmentId: created.assignment.id,
      state: ProposalReviewRequestState.REQUESTED,
      requestComment: 'Please add a detailed budget breakdown.',
    });

    await setProposalEditingRule(created.instance.instance.id, false);

    const authorCaller = await createAuthenticatedCaller(created.author.email);

    const result = await authorCaller.decision.updateProposal({
      proposalId: created.proposal.id,
      data: { title: 'Revised After Feedback' },
    });

    expect(result.profile.name).toBe('Revised After Feedback');
  });

  it('should report isEditable false to the author while editing is disabled', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const author = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    const proposal = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Submitted Proposal' },
      status: ProposalStatus.SUBMITTED,
    });

    await setProposalEditingRule(instance.instance.id, false);

    const authorCaller = await createAuthenticatedCaller(author.email);

    const [detail, list] = await Promise.all([
      authorCaller.decision.getProposal({ profileId: proposal.profileId }),
      authorCaller.decision.listProposals({
        processInstanceId: instance.instance.id,
      }),
    ]);

    expect(detail.isEditable).toBe(false);
    expect(list.items.find((item) => item.id === proposal.id)?.isEditable).toBe(
      false,
    );
  });

  it('should report isEditable true to the author while editing is enabled', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const author = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    const proposal = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Submitted Proposal' },
      status: ProposalStatus.SUBMITTED,
    });

    await setProposalEditingRule(instance.instance.id, true);

    const authorCaller = await createAuthenticatedCaller(author.email);

    const [detail, list] = await Promise.all([
      authorCaller.decision.getProposal({ profileId: proposal.profileId }),
      authorCaller.decision.listProposals({
        processInstanceId: instance.instance.id,
      }),
    ]);

    expect(detail.isEditable).toBe(true);
    expect(list.items.find((item) => item.id === proposal.id)?.isEditable).toBe(
      true,
    );
  });
});

describe.concurrent('updateProposal validation', () => {
  it('should skip validation when proposal is in draft status', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: {
        type: 'object',
        required: ['title', 'summary'],
        'x-field-order': ['title', 'summary'],
        properties: {
          title: {
            type: 'string',
            title: 'Title',
            minLength: 1,
            'x-format': 'short-text',
          },
          summary: {
            type: 'string',
            title: 'Project Summary',
            minLength: 1,
            'x-format': 'long-text',
          },
        },
      },
    });

    const instance = setup.instance;

    // Proposal is created in DRAFT status by default
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Draft' },
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Updating proposalData on a draft should succeed even with missing required fields
    const result = await caller.decision.updateProposal({
      proposalId: proposal.id,
      data: {
        proposalData: {
          ...parseProposalData(proposal.proposalData),
          title: 'Updated Draft',
        },
      },
    });

    expect(result.proposalData).toMatchObject({ title: 'Updated Draft' });
  });

  it('should reject update when required fields are missing from collaboration document on non-draft proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: {
        type: 'object',
        required: ['title', 'summary'],
        'x-field-order': ['title', 'summary'],
        properties: {
          title: {
            type: 'string',
            title: 'Title',
            minLength: 1,
            'x-format': 'short-text',
          },
          summary: {
            type: 'string',
            title: 'Project Summary',
            minLength: 1,
            'x-format': 'long-text',
          },
        },
      },
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Draft' },
      status: ProposalStatus.SUBMITTED,
    });

    const collaborationDocId = `proposal-${proposal.id}`;

    // Seed title but omit the required summary field
    mockCollab.setDocFragments(collaborationDocId, {
      title: 'Draft',
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.updateProposal({
        proposalId: proposal.id,
        data: {
          proposalData: {
            ...parseProposalData(proposal.proposalData),
            title: 'Updated Draft',
          },
        },
      }),
    ).rejects.toMatchObject({
      cause: { statusCode: 400 },
    });
  });
});

describe.concurrent('updateProposal collaboration document id', () => {
  it('should reject an update that points the proposal at another collaboration document', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: 'Own Proposal' },
    });

    const currentData = parseProposalData(proposal.proposalData);
    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.updateProposal({
        proposalId: proposal.id,
        data: {
          proposalData: {
            ...currentData,
            collaborationDocId: 'proposal-00000000-0000-0000-0000-000000000000',
          },
        },
      }),
    ).rejects.toMatchObject({
      cause: { name: 'ValidationError' },
    });

    const stored = await db.query.proposals.findFirst({
      where: { id: proposal.id },
    });

    expect(parseProposalData(stored?.proposalData).collaborationDocId).toBe(
      currentData.collaborationDocId,
    );
  });

  it('should allow an update that resends the collaboration document id the proposal already has', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: 'Own Proposal' },
    });

    const currentData = parseProposalData(proposal.proposalData);
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.updateProposal({
      proposalId: proposal.id,
      data: {
        proposalData: {
          ...currentData,
          collaborationDocId: currentData.collaborationDocId,
        },
      },
    });

    expect(parseProposalData(result.proposalData).collaborationDocId).toBe(
      currentData.collaborationDocId,
    );
  });

  it('should reject an update that omits the collaboration document id the proposal has', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: 'Own Proposal' },
    });

    const { collaborationDocId: storedDocId, ...dataWithoutDocId } =
      parseProposalData(proposal.proposalData);
    expect(storedDocId).toBeDefined();

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.updateProposal({
        proposalId: proposal.id,
        data: {
          proposalData: { ...dataWithoutDocId, budget: 4200 },
        },
      }),
    ).rejects.toMatchObject({
      cause: { name: 'ValidationError' },
    });

    const stored = await db.query.proposals.findFirst({
      where: { id: proposal.id },
    });

    expect(parseProposalData(stored?.proposalData).collaborationDocId).toBe(
      storedDocId,
    );
  });
});

describe.concurrent('updateProposal checkpointVersion', () => {
  it('should stamp collaborationDocVersionId when checkpointVersion is provided on a submitted proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal' },
      status: ProposalStatus.SUBMITTED,
    });

    const collaborationDocId = `proposal-${proposal.id}`;

    mockCollab.setDocFragments(collaborationDocId, {
      title: 'Test Proposal',
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.updateProposal({
      proposalId: proposal.id,
      data: {
        proposalData: {
          ...parseProposalData(proposal.proposalData),
          title: 'Updated Proposal',
        },
        checkpointVersion: { type: 'update' },
      },
    });

    expect(
      (result.proposalData as Record<string, unknown>)
        .collaborationDocVersionId,
    ).toBe(1);
  });

  it('should not stamp collaborationDocVersionId when checkpointVersion is omitted', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal' },
      status: ProposalStatus.SUBMITTED,
    });

    const collaborationDocId = `proposal-${proposal.id}`;

    mockCollab.setDocFragments(collaborationDocId, {
      title: 'Test Proposal',
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.updateProposal({
      proposalId: proposal.id,
      data: {
        proposalData: {
          ...parseProposalData(proposal.proposalData),
          title: 'Updated Proposal',
        },
      },
    });

    expect(
      (result.proposalData as Record<string, unknown>)
        .collaborationDocVersionId,
    ).toBeUndefined();
  });

  it('should not stamp collaborationDocVersionId on a draft even with checkpointVersion', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Proposal is created in DRAFT status by default
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Draft Proposal', description: 'A test' },
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.updateProposal({
      proposalId: proposal.id,
      data: {
        proposalData: { title: 'Updated Draft' },
        checkpointVersion: { type: 'update' },
      },
    });

    expect(
      (result.proposalData as Record<string, unknown>)
        .collaborationDocVersionId,
    ).toBeUndefined();
  });
});

/** The rule and its rationale live in `canEditProposalContent` (proposalAuth.ts). */
describe.concurrent('updateProposal data authorization', () => {
  it('lets the author edit their own proposal data', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const author = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    const [proposal, authorCaller] = await Promise.all([
      testData.createProposal({
        userEmail: author.email,
        processInstanceId: instance.instance.id,
        proposalData: { title: 'Author Proposal' },
      }),
      createAuthenticatedCaller(author.email),
    ]);

    const result = await authorCaller.decision.updateProposal({
      proposalId: proposal.id,
      data: {
        proposalData: {
          ...parseProposalData(proposal.proposalData),
          title: 'Edited by author',
        },
      },
    });

    expect(result.proposalData).toMatchObject({ title: 'Edited by author' });
  });

  it('lets an invited collaborator edit the proposal data', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const [author, collaborator] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
    ]);

    const [proposal, collaboratorCaller] = await Promise.all([
      testData.createProposal({
        userEmail: author.email,
        processInstanceId: instance.instance.id,
        proposalData: { title: 'Shared Proposal' },
      }),
      createAuthenticatedCaller(collaborator.email),
    ]);

    // Mirrors an accepted share invite: the Member role on the proposal's own
    // profile (profile READ only) plus membership of the parent process.
    await testData.grantProfileAccess(
      proposal.profileId,
      collaborator.authUserId,
      collaborator.email,
      false,
    );

    const result = await collaboratorCaller.decision.updateProposal({
      proposalId: proposal.id,
      data: {
        title: 'Edited by collaborator',
        proposalData: {
          ...parseProposalData(proposal.proposalData),
          title: 'Edited by collaborator',
        },
      },
    });

    expect(result.proposalData).toMatchObject({
      title: 'Edited by collaborator',
    });
    // The same gate guards the `profiles.name` write.
    expect(result.profile.name).toBe('Edited by collaborator');
  });

  it('rejects a mixed payload that smuggles content past the admin status branch', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const [author, adminCaller] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      createAuthenticatedCaller(setup.userEmail),
    ]);

    const proposal = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Member Proposal' },
      status: ProposalStatus.SUBMITTED,
    });

    await expect(
      adminCaller.decision.updateProposal({
        proposalId: proposal.id,
        data: {
          status: ProposalStatus.APPROVED,
          proposalData: {
            ...parseProposalData(proposal.proposalData),
            title: 'Smuggled edit',
          },
        },
      }),
    ).rejects.toMatchObject({
      cause: { statusCode: 403 },
    });

    const row = await db.query.proposals.findFirst({
      where: { id: proposal.id },
      columns: { proposalData: true, status: true },
    });
    expect(parseProposalData(row?.proposalData).title).toBe('Member Proposal');
    expect(row?.status).toBe(ProposalStatus.SUBMITTED);
  });

  it('lets a decision admin change status and visibility on a proposal they did not author', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const [author, adminCaller] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      createAuthenticatedCaller(setup.userEmail),
    ]);

    const proposal = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Member Proposal' },
      status: ProposalStatus.SUBMITTED,
    });

    const result = await adminCaller.decision.updateProposal({
      proposalId: proposal.id,
      data: { status: ProposalStatus.APPROVED, visibility: Visibility.HIDDEN },
    });

    expect(result.status).toBe(ProposalStatus.APPROVED);
    expect(result.visibility).toBe(Visibility.HIDDEN);
  });

  it('reports isEditable false to a decision admin with no standing on the proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const [author, adminCaller] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      createAuthenticatedCaller(setup.userEmail),
    ]);

    // With the phase open for editing, only the content gate decides.
    const [proposal] = await Promise.all([
      testData.createProposal({
        userEmail: author.email,
        processInstanceId: instance.instance.id,
        proposalData: { title: 'Member Proposal' },
        status: ProposalStatus.SUBMITTED,
      }),
      setProposalEditingRule(instance.instance.id, true),
    ]);

    const detail = await adminCaller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(detail.isEditable).toBe(false);
  });

  it('rejects a decision admin editing proposal data they have no standing on', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const [author, adminCaller] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      createAuthenticatedCaller(setup.userEmail),
    ]);

    const proposal = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Admin Reviewed Proposal' },
    });

    await expect(
      adminCaller.decision.updateProposal({
        proposalId: proposal.id,
        data: {
          proposalData: {
            ...parseProposalData(proposal.proposalData),
            title: 'Edited by admin',
          },
        },
      }),
    ).rejects.toMatchObject({
      cause: { statusCode: 403 },
    });

    const row = await db.query.proposals.findFirst({
      where: { id: proposal.id },
      columns: { proposalData: true },
    });
    expect(parseProposalData(row?.proposalData).title).toBe(
      'Admin Reviewed Proposal',
    );
  });

  it('rejects another process member editing or renaming a draft they did not author', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // A second member of the same process: no grant on the proposal profile,
    // no admin rights on the decision.
    const [author, otherMember] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
    ]);

    // A draft skips template validation, so a missing gate surfaces here as a
    // successful write rather than a 400 from validation.
    const [draft, otherMemberCaller] = await Promise.all([
      testData.createProposal({
        userEmail: author.email,
        processInstanceId: instance.instance.id,
        proposalData: { title: 'Private Draft' },
      }),
      createAuthenticatedCaller(otherMember.email),
    ]);

    await expect(
      otherMemberCaller.decision.updateProposal({
        proposalId: draft.id,
        data: {
          title: 'Hijacked Draft',
          proposalData: {
            ...parseProposalData(draft.proposalData),
            title: 'Hijacked Draft',
          },
        },
      }),
    ).rejects.toMatchObject({
      cause: { statusCode: 403 },
    });

    const row = await db.query.proposals.findFirst({
      where: { id: draft.id },
      columns: { proposalData: true },
    });
    expect(parseProposalData(row?.proposalData).title).toBe('Private Draft');
  });
});

describeDecisionAccessTierGating('updateProposal', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);

      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;
      const proposal = await testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instance.instance.id,
        proposalData: { title: 'no-JWT should not reach this' },
      });

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.updateProposal({
          proposalId: proposal.id,
          data: { visibility: Visibility.HIDDEN },
        }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'admits anon-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);

      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;
      const proposal = await testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instance.instance.id,
        proposalData: { title: 'anon should bounce' },
      });

      const caller = await callers.anonJwt();

      await expectPassesAccessTierGate(
        caller.decision.updateProposal({
          proposalId: proposal.id,
          data: { visibility: Visibility.HIDDEN },
        }),
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'admits user-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);

      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;
      const proposal = await testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instance.instance.id,
        proposalData: { title: 'anon should bounce' },
      });

      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(
        caller.decision.updateProposal({
          proposalId: proposal.id,
          data: { visibility: Visibility.HIDDEN },
        }),
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);

      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;
      const proposal = await testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instance.instance.id,
        proposalData: { title: 'Common-JWT owner updates' },
      });

      const caller = await callers.networkJwt(setup.userEmail);

      const result = await caller.decision.updateProposal({
        proposalId: proposal.id,
        data: { visibility: Visibility.HIDDEN },
      });

      expect(result.visibility).toBe(Visibility.HIDDEN);
    },
  ),
});

describe.concurrent('updateProposal develop window', () => {
  it('lets the author edit an advanced entry while selections are pending', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, caller, entry } = await createDevelopEntry({
      testData,
      advance: true,
    });

    const [detail, list] = await Promise.all([
      caller.decision.getProposal({ profileId: entry.profileId }),
      caller.decision.listProposals({ processInstanceId: instanceId }),
    ]);

    expect(detail.status).toBe(ProposalStatus.SUBMITTED);
    expect(detail.isEditable).toBe(true);
    expect(list.items.find((item) => item.id === entry.id)?.isEditable).toBe(
      true,
    );

    const result = await caller.decision.updateProposal({
      proposalId: entry.id,
      data: { title: 'Refined entry' },
    });

    expect(result.profile.name).toBe('Refined entry');
  });

  it('closes an advanced entry once selections are confirmed', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { caller, entry, confirmSelections } = await createDevelopEntry({
      testData,
      advance: true,
    });
    await confirmSelections();

    const detail = await caller.decision.getProposal({
      profileId: entry.profileId,
    });

    expect(detail.isEditable).toBe(false);
    await expect(
      caller.decision.updateProposal({
        proposalId: entry.id,
        data: { title: 'Refined entry' },
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });

  it('closes an advanced entry when the current phase is not a develop phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, caller, entry } = await createDevelopEntry({
      testData,
      advance: true,
    });
    await updateInstancePhases(instanceId, (phases, currentStateId) =>
      phases.map((phase) =>
        phase.phaseId === currentStateId
          ? {
              ...phase,
              rules: {
                ...phase.rules,
                proposals: { ...phase.rules?.proposals, develop: false },
              },
            }
          : phase,
      ),
    );

    const detail = await caller.decision.getProposal({
      profileId: entry.profileId,
    });

    expect(detail.isEditable).toBe(false);
    await expect(
      caller.decision.updateProposal({
        proposalId: entry.id,
        data: { title: 'Refined entry' },
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });

  it('keeps a draft entry editable once selections are confirmed', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { caller, entry, confirmSelections } = await createDevelopEntry({
      testData,
      advance: false,
    });
    await confirmSelections();

    const detail = await caller.decision.getProposal({
      profileId: entry.profileId,
    });

    expect(detail.isEditable).toBe(true);

    const result = await caller.decision.updateProposal({
      proposalId: entry.id,
      data: { title: 'Refined draft' },
    });

    expect(result.profile.name).toBe('Refined draft');
  });
});

/**
 * An entry developed from the source by a member with Develop Proposals, in a
 * develop phase that is followed by a results phase (edits are refused in the
 * last phase).
 */
async function createDevelopEntry({
  testData,
  advance,
}: {
  testData: TestDecisionsDataManager;
  advance: boolean;
}) {
  const { setup, instanceId, source } = await createDevelopPhaseSetup({
    testData,
  });
  await updateInstancePhases(instanceId, (phases) => [
    ...phases,
    { phaseId: 'results', name: 'Results', rules: {} },
  ]);
  const developer = await createDevelopProposalsMember({ testData, setup });
  const caller = await createAuthenticatedCaller(developer.email);
  const entry = await caller.decision.createDevelopedProposal({
    processInstanceId: instanceId,
    sourceProposalIds: [source.id],
    proposalData: { title: 'Developed' },
  });
  testData.trackProfileForCleanup(entry.profileId);

  if (advance) {
    await caller.decision.submitDevelopedProposal({ proposalId: entry.id });
  }

  /** An admin confirms the selections, which closes the develop window. */
  const confirmSelections = async () => {
    const adminCaller = await createAuthenticatedCaller(setup.userEmail);
    await adminCaller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [source.id],
    });
  };

  return { instanceId, caller, entry, confirmSelections };
}
