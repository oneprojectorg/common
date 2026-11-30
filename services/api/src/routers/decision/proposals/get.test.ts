import { mockCollab, textFragment } from '@op/collab/testing';
import {
  TestDecisionsDataManager,
  addResultsPhase,
  createDevelopPhaseSetup,
  createDevelopProposalsMember,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProposalStatus,
  Visibility,
  decisionProcesses,
  processInstances,
  profileUserToAccessRoles,
  profileUsers,
  proposals,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import { transformFormDataToProcessSchema as cowopSchema } from '../../../../../../apps/app/src/components/Profile/CreateDecisionProcessModal/schemas/cowop';
import { transformFormDataToProcessSchema as horizonSchema } from '../../../../../../apps/app/src/components/Profile/CreateDecisionProcessModal/schemas/horizon';
import { transformFormDataToProcessSchema as simpleSchema } from '../../../../../../apps/app/src/components/Profile/CreateDecisionProcessModal/schemas/simple';
import {
  attachFormSchema,
  entrySchema,
  insertFormSchema,
  instanceTemplate,
} from '../../../test/helpers/formSchemaTestUtils';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating/decision';
import { uploadProposalAttachmentForTest } from '../../../test/helpers/proposalAttachmentTestUtils';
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

/** A develop phase whose draft entry belongs to a member, not to the admin. */
async function createDraftDevelopEntry(testData: TestDecisionsDataManager) {
  const { setup, instanceId, source } = await createDevelopPhaseSetup({
    testData,
  });
  const developer = await createDevelopProposalsMember({ testData, setup });
  const developerCaller = await createAuthenticatedCaller(developer.email);
  const entry = await developerCaller.decision.createDevelopedProposal({
    processInstanceId: instanceId,
    sourceProposalIds: [source.id],
    proposalData: { title: 'Developed entry' },
  });
  testData.trackProfileForCleanup(entry.profileId);
  return { setup, instanceId, entry };
}

describe.concurrent('getProposal', () => {
  it('should return a proposal with its content by profileId', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposalData = {
      title: 'Community Garden Project',
      description: 'A proposal to create a community garden in the park',
      budget: 5000,
      timeline: '3 months',
    };

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    expect(result.profileId).toBe(proposal.profileId);
    expect(result.processInstanceId).toBe(instance.instance.id);
    expect(result.proposalData).toMatchObject({
      title: 'Community Garden Project',
      description: 'A proposal to create a community garden in the park',
      budget: { amount: 5000, currency: 'USD' },
      timeline: '3 months',
    });
  });

  it('given a proposal is submitted, when it is read back, then it carries its short code, and a draft carries none', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceId = setup.instance.instance.id;
    const submitted = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Gets a code' },
    });
    const draft = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Stays a draft' },
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);
    await caller.decision.submitProposal({ proposalId: submitted.id });

    const coded = await caller.decision.getProposal({
      profileId: submitted.profileId,
    });
    const uncoded = await caller.decision.getProposal({
      profileId: draft.profileId,
    });

    expect(coded.shortCode).toBe(101);
    expect(uncoded.shortCode).toBeNull();
  });

  it('should include isEditable for admin users', async ({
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
      proposalData: { title: 'Test Proposal', description: 'A test proposal' },
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.isEditable).toBe(true);
  });

  it('should set isEditable to false for non-admin users who are not owners', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create two non-admin members in parallel
    const [memberA, memberB] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
    ]);

    // MemberA creates a proposal and it gets submitted
    const proposal = await testData.createProposal({
      userEmail: memberA.email,
      processInstanceId: instance.instance.id,
      proposalData: {
        title: 'Test Proposal',
        description: 'A test proposal',
      },
    });

    await db
      .update(proposals)
      .set({ status: ProposalStatus.SUBMITTED })
      .where(eq(proposals.id, proposal.id));

    // MemberB should not be able to edit memberA's proposal
    const memberBCaller = await createAuthenticatedCaller(memberB.email);

    const result = await memberBCaller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.isEditable).toBe(false);
  });

  it('should allow proposal owner to edit their own proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a member who will submit a proposal
    const submitter = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    // Submitter creates their own proposal
    const proposal = await testData.createProposal({
      userEmail: submitter.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'My Proposal', description: 'My description' },
    });

    const submitterCaller = await createAuthenticatedCaller(submitter.email);

    const result = await submitterCaller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.isEditable).toBe(true);
  });

  it('marks an advanced entry editable for a decision admin who is not its member while the develop window is open, and not for a non-member without admin', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, source } = await createDevelopPhaseSetup({
      testData,
    });
    await addResultsPhase({ instanceId });
    const [author, otherDeveloper] = await Promise.all([
      createDevelopProposalsMember({ testData, setup }),
      createDevelopProposalsMember({ testData, setup }),
    ]);
    const [authorCaller, otherCaller, adminCaller] = await Promise.all([
      createAuthenticatedCaller(author.email),
      createAuthenticatedCaller(otherDeveloper.email),
      createAuthenticatedCaller(setup.userEmail),
    ]);
    const entry = await authorCaller.decision.createDevelopedProposal({
      processInstanceId: instanceId,
      sourceProposalIds: [source.id],
      proposalData: { title: 'Developed' },
    });
    testData.trackProfileForCleanup(entry.profileId);
    await authorCaller.decision.submitDevelopedProposal({
      proposalId: entry.id,
    });

    const [adminView, otherView] = await Promise.all([
      adminCaller.decision.getProposal({ profileId: entry.profileId }),
      otherCaller.decision.getProposal({ profileId: entry.profileId }),
    ]);

    expect(adminView.isEditable).toBe(true);
    expect(otherView.isEditable).toBe(false);
  });

  it('reports isEditable as the update gate decides once editing is closed for the phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance;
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
    const proposal = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Submitted' },
    });
    await db
      .update(proposals)
      .set({ status: ProposalStatus.SUBMITTED })
      .where(eq(proposals.id, proposal.id));
    const [adminCaller, otherCaller] = await Promise.all([
      createAuthenticatedCaller(setup.userEmail),
      createAuthenticatedCaller(otherMember.email),
    ]);

    const [adminView, otherView] = await Promise.all([
      adminCaller.decision.getProposal({ profileId: proposal.profileId }),
      otherCaller.decision.getProposal({ profileId: proposal.profileId }),
    ]);

    expect(adminView.isEditable).toBe(true);
    await expect(
      adminCaller.decision.updateProposal({
        proposalId: proposal.id,
        data: { title: 'Edited by an admin' },
      }),
    ).resolves.toMatchObject({ id: proposal.id });
    expect(otherView.isEditable).toBe(false);
    await expect(
      otherCaller.decision.updateProposal({
        proposalId: proposal.id,
        data: { title: 'Edited by a member' },
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('marks no proposal editable in the results phase, not even for a decision admin, as the update refuses it', async ({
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
      proposalData: { title: 'Submitted' },
    });
    await db
      .update(proposals)
      .set({ status: ProposalStatus.SUBMITTED })
      .where(eq(proposals.id, proposal.id));
    await db
      .update(processInstances)
      .set({ currentStateId: 'final' })
      .where(eq(processInstances.id, instance.instance.id));
    const adminCaller = await createAuthenticatedCaller(setup.userEmail);

    const adminView = await adminCaller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(adminView.isEditable).toBe(false);
    await expect(
      adminCaller.decision.updateProposal({
        proposalId: proposal.id,
        data: { title: 'Edited in the results phase' },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  // Mirrors the server `assertPostWriteAccess` comment gate — a decision
  // participant has `decisions: SUBMIT_PROPOSALS` on the decision profile and
  // must be admitted to comment on proposals in that decision. The frontend
  // hides the comment box on `access.submitProposals`, so this bit must be
  // true when the caller has SUBMIT_PROPOSALS via the parent-decision role,
  // not only when they have it on the proposal's own profile.
  it('should set access.submitProposals=true when the caller has SUBMIT_PROPOSALS via the parent decision role', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance;

    // Owner creates the proposal so the caller has no proposal-profile role.
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: {
        title: 'Participant comment gate',
        description: 'desc',
      },
    });
    // Submit the proposal so non-owners can read it (drafts are owner-only).
    await db
      .update(proposals)
      .set({ status: ProposalStatus.SUBMITTED })
      .where(eq(proposals.id, proposal.id));

    // Add the caller to the decision profile only — no proposal-profile role.
    const participant = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });
    const participantCaller = await createAuthenticatedCaller(
      participant.email,
    );

    const result = await participantCaller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.access?.submitProposals).toBe(true);
  });

  // The flip side: a caller with no role on the decision profile and no role
  // on the proposal profile must NOT see `access.submitProposals=true`, so
  // the frontend keeps the comment box hidden for them. (The proposal here is
  // public-reachable only because the read gate falls back to `assertInstanceProfileAccess`
  // — that fallback is out of scope for this test.)
  it('should set access.submitProposals=false when the caller has no role on the decision or proposal', async ({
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
      proposalData: { title: 'No-role caller', description: 'desc' },
    });
    await db
      .update(proposals)
      .set({ status: ProposalStatus.SUBMITTED })
      .where(eq(proposals.id, proposal.id));

    // Org member with no decision-profile role and no proposal-profile role.
    const stranger = await testData.createMemberUser({
      organization: setup.organization,
    });
    const strangerCaller = await createAuthenticatedCaller(stranger.email);

    const result = await strangerCaller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.access?.submitProposals).toBe(false);
  });

  it('should throw NotFoundError for non-existent proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 0,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.getProposal({
        profileId: '00000000-0000-0000-0000-000000000000',
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('should return hidden proposal to admin', async ({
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
      proposalData: { title: 'Hidden Proposal', description: 'A test' },
    });

    const adminCaller = await createAuthenticatedCaller(setup.userEmail);

    // Hide the proposal
    await adminCaller.decision.updateProposal({
      proposalId: proposal.id,
      data: { visibility: Visibility.HIDDEN },
    });

    // Admin should still be able to get the hidden proposal
    const result = await adminCaller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    expect(result.visibility).toBe(Visibility.HIDDEN);
  });

  it('should return hidden proposal to its owner', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a member who will submit a proposal and admin caller in parallel
    const [submitter, adminCaller] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      createAuthenticatedCaller(setup.userEmail),
    ]);

    const proposal = await testData.createProposal({
      userEmail: submitter.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'My Proposal', description: 'My description' },
    });

    // Admin hides the proposal
    await adminCaller.decision.updateProposal({
      proposalId: proposal.id,
      data: { visibility: Visibility.HIDDEN },
    });

    // Owner should still be able to get their hidden proposal
    const submitterCaller = await createAuthenticatedCaller(submitter.email);
    const result = await submitterCaller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    expect(result.visibility).toBe(Visibility.HIDDEN);
  });

  it('should hide proposal with HIDDEN visibility from non-admin, non-owner members', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Submitter creates the proposal; another member tries to fetch it once hidden
    const [submitter, otherMember, adminCaller] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      createAuthenticatedCaller(setup.userEmail),
    ]);

    const proposal = await testData.createProposal({
      userEmail: submitter.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Secret Proposal', description: 'Hidden idea' },
    });

    // Admin hides the proposal
    await adminCaller.decision.updateProposal({
      proposalId: proposal.id,
      data: { visibility: Visibility.HIDDEN },
    });

    // Another member (read access, but not admin or owner) should get NotFound
    const otherCaller = await createAuthenticatedCaller(otherMember.email);
    await expect(
      otherCaller.decision.getProposal({
        profileId: proposal.profileId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('should return hidden proposal to invited collaborators on the proposal profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Submitter, a separate collaborator, and the org admin caller
    const [submitter, collaborator, adminCaller] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      createAuthenticatedCaller(setup.userEmail),
    ]);

    const proposal = await testData.createProposal({
      userEmail: submitter.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Co-authored Hidden Proposal' },
      seedCollabDoc: true,
    });

    // Add the collaborator as a profileUser on the proposal's profile —
    // mirrors what acceptProposalInvite does in production.
    const [collaboratorProfileUser] = await db
      .insert(profileUsers)
      .values({
        profileId: proposal.profileId,
        authUserId: collaborator.authUserId,
        email: collaborator.email,
      })
      .returning();

    if (!collaboratorProfileUser) {
      throw new Error('Failed to create collaborator profileUser');
    }

    await db.insert(profileUserToAccessRoles).values({
      profileUserId: collaboratorProfileUser.id,
      accessRoleId: ROLES.MEMBER.id,
    });

    // Admin hides the proposal
    await adminCaller.decision.updateProposal({
      proposalId: proposal.id,
      data: { visibility: Visibility.HIDDEN },
    });

    // Collaborator (not the submitter, not an admin) should still see the hidden proposal
    const collaboratorCaller = await createAuthenticatedCaller(
      collaborator.email,
    );
    const result = await collaboratorCaller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    expect(result.visibility).toBe(Visibility.HIDDEN);
  });

  it('should return json documentContent when collaborationDocId exists and doc is fetched', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create proposal first to get the API-generated collaborationDocId
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: {
        title: 'TipTap Test Proposal',
      },
    });

    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId: string;
    };

    const mockTipTapContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Rich content from TipTap Cloud' }],
        },
      ],
    };
    mockCollab.setDocResponse(collaborationDocId, mockTipTapContent);

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.proposalData).toMatchObject({
      title: 'TipTap Test Proposal',
      collaborationDocId: expect.any(String),
    });
    expect(result.documentContent).toEqual({
      type: 'json',
      fragments: {
        default: mockTipTapContent,
      },
    });
  });

  it('should mark documentContent unavailable when TipTap returns 404 so the client can poll', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // 404 is the default behavior when docId not in docResponses

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: {
        title: 'Missing Doc Proposal',
      },
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    // A failed TipTap fetch must not fail the whole read: the proposal still
    // resolves and documentContent is marked unavailable so the client can
    // poll (still syncing) and only show "content not found" after a bounded
    // wait — instead of flashing an error inline.
    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.proposalData).toMatchObject({
      title: 'Missing Doc Proposal',
    });
    expect(result.documentContent).toEqual({ type: 'unavailable' });
    expect(result.htmlContent).toBeUndefined();
  });

  it('should fetch the saved collaboration version for non-draft proposals', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const latestContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Latest live draft content' }],
        },
      ],
    };
    const checkpointContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Checkpointed version content' }],
        },
      ],
    };

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: {
        title: 'Submitted Versioned Proposal',
      },
    });

    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId: string;
    };

    mockCollab.setDocResponse(collaborationDocId, latestContent);
    mockCollab.setVersionedDocResponse(
      collaborationDocId,
      2,
      checkpointContent,
    );

    await db
      .update(proposals)
      .set({
        status: ProposalStatus.SUBMITTED,
        proposalData: {
          ...(proposal.proposalData as Record<string, unknown>),
          collaborationDocVersionId: 2,
        },
      })
      .where(eq(proposals.id, proposal.id));

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.documentContent).toEqual({
      type: 'json',
      fragments: {
        default: checkpointContent,
      },
    });
  });

  it('should serve versioned system field fragments for submitted proposals', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: {
        type: 'object',
        'x-field-order': ['title', 'budget', 'category', 'summary'],
        properties: {
          title: {
            type: 'string',
            title: 'Title',
            'x-format': 'short-text',
          },
          budget: {
            type: 'object',
            title: 'Budget',
            'x-format': 'money',
            properties: {
              amount: { type: 'number' },
              currency: { type: 'string', default: 'USD' },
            },
          },
          category: {
            type: ['string', 'null'],
            title: 'Category',
            'x-format': 'dropdown',
          },
          summary: {
            type: 'string',
            title: 'Summary',
            'x-format': 'long-text',
          },
        },
      },
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Stale Title' },
    });

    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId: string;
    };

    // Latest (live) fragments — should NOT be served for submitted proposals
    mockCollab.setDocFragmentResponses(collaborationDocId, {
      title: textFragment('Latest Title'),
      budget: textFragment('{"amount":999,"currency":"USD"}'),
      category: textFragment('Latest Category'),
      summary: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Latest summary' }],
          },
        ],
      },
    });

    // Pinned version fragments — should be served for submitted proposals
    mockCollab.setVersionedDocFragmentResponses(collaborationDocId, 2, {
      title: textFragment('Pinned Title'),
      budget: textFragment('{"amount":500,"currency":"EUR"}'),
      category: textFragment('Pinned Category'),
      summary: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Pinned summary' }],
          },
        ],
      },
    });

    // Mark proposal as submitted with pinned version
    await db
      .update(proposals)
      .set({
        status: ProposalStatus.SUBMITTED,
        proposalData: {
          ...(proposal.proposalData as Record<string, unknown>),
          collaborationDocVersionId: 2,
        },
      })
      .where(eq(proposals.id, proposal.id));

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    // documentContent should contain the pinned version fragments
    const fragments = (
      result.documentContent as {
        type: 'json';
        fragments: Record<string, unknown>;
      }
    ).fragments;
    expect(fragments.title).toEqual(textFragment('Pinned Title'));
    expect(fragments.budget).toEqual(
      textFragment('{"amount":500,"currency":"EUR"}'),
    );
    expect(fragments.category).toEqual(textFragment('Pinned Category'));
  });

  it('should fetch the latest collaboration content for draft proposals', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const latestContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Unsaved draft content' }],
        },
      ],
    };
    const checkpointContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Old checkpoint content' }],
        },
      ],
    };

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: {
        title: 'Draft Versioned Proposal',
      },
    });

    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId: string;
    };

    mockCollab.setDocResponse(collaborationDocId, latestContent);
    mockCollab.setVersionedDocResponse(
      collaborationDocId,
      2,
      checkpointContent,
    );

    await db
      .update(proposals)
      .set({
        proposalData: {
          ...(proposal.proposalData as Record<string, unknown>),
          collaborationDocVersionId: 2,
        },
      })
      .where(eq(proposals.id, proposal.id));

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.documentContent).toEqual({
      type: 'json',
      fragments: {
        default: latestContent,
      },
    });
  });

  it('should handle legacy proposal data with null fields', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create proposal first
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: {
        title: 'Legacy Data Test',
      },
    });

    // Simulate legacy data: all optional fields explicitly set to null
    // This mirrors what we found in the production database
    const legacyProposalData = {
      title: 'Legacy Data Test',
      description: null,
      content: null,
      category: null,
      budget: null,
      attachmentIds: null,
      collaborationDocId: null,
      // Include a custom field to test looseObject passthrough
      customLegacyField: 'preserved',
    };

    await db
      .update(proposals)
      .set({ proposalData: legacyProposalData })
      .where(eq(proposals.id, proposal.id));

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    // Should successfully parse without errors
    expect(result.id).toBe(proposal.id);

    // Verify the entire proposalData object
    // All null values are preserved (via .nullish()), except:
    // - category: null -> [] via normalization
    // - attachmentIds: null -> [] via transform
    expect(result.proposalData).toEqual({
      title: 'Legacy Data Test',
      description: null,
      content: null,
      category: [],
      budget: null,
      attachmentIds: [],
      collaborationDocId: null,
      customLegacyField: 'preserved', // looseObject preserves extra fields
    });
  });

  /**
   * Legacy schema compatibility tests.
   *
   * The cowop, horizon, and simple decision templates store the proposalTemplate
   * in `decision_processes.process_schema` (not in `instanceData`). The template
   * defines budget as `{ type: 'number' }` with no `x-field-order`. The resolver
   * (`resolveProposalTemplate`) falls back to `process_schema.proposalTemplate`
   * when `instanceData.proposalTemplate` is absent.
   *
   * These tests simulate the production layout: legacy process_schema with
   * proposalTemplate, no proposalTemplate in instanceData, and proposal data
   * stored as either a plain number or an `{ amount, currency }` object.
   *
   * Category uses the legacy `{ type: ['string', 'null'], enum: [..., null] }`
   * format in these templates. The schema is returned as-is —
   * `parseSchemaOptions` handles both `enum` and `oneOf` on the frontend.
   *
   * @see https://github.com/oneprojectorg/common/pull/601#discussion_r2803602140
   */
  it('should parse legacy cowop proposal via process_schema fallback', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // 1. Generate the legacy cowop process_schema using the actual schema function.
    //    Budget is { type: 'number' }, no x-field-order — matching production.
    const cowopProcessSchema = cowopSchema({
      processName: 'COWOP Democratic Budgeting',
      totalBudget: 100000,
      budgetCapAmount: 10000,
      requireBudget: true,
      categories: ['Infrastructure', 'Education'],
    });

    await db
      .update(decisionProcesses)
      .set({ processSchema: cowopProcessSchema })
      .where(eq(decisionProcesses.id, setup.process.id));

    // 2. Remove proposalTemplate from instanceData so resolveProposalTemplate
    //    falls back to process_schema (matching how legacy instances work).
    const instanceRecord = await db.query.processInstances.findFirst({
      where: { id: instance.instance.id },
    });

    if (!instanceRecord) {
      throw new Error('Instance record not found');
    }

    const { proposalTemplate: _, ...instanceDataWithoutTemplate } =
      instanceRecord.instanceData as Record<string, unknown>;

    await db
      .update(processInstances)
      .set({ instanceData: instanceDataWithoutTemplate })
      .where(eq(processInstances.id, instance.instance.id));

    // 3. Create proposal and simulate legacy data with budget as plain number
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Cowop Legacy Proposal' },
    });

    await db
      .update(proposals)
      .set({
        proposalData: {
          title: 'Cowop Legacy Proposal',
          description: 'A community garden project',
          budget: 7500,
          category: 'Infrastructure',
          collaborationDocId: null,
        },
      })
      .where(eq(proposals.id, proposal.id));

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    expect(result.proposalData).toMatchObject({
      title: 'Cowop Legacy Proposal',
      description: 'A community garden project',
      budget: { amount: 7500, currency: 'USD' },
      category: ['Infrastructure'],
    });

    // Verify the proposalTemplate was resolved from process_schema.
    // Legacy templates retain their enum format in the schema.
    expect(result.proposalTemplate).toMatchObject({
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        budget: { type: 'number', maximum: 10000 },
        category: {
          type: ['string', 'null'],
          enum: ['Infrastructure', 'Education', null],
        },
      },
    });
  });

  it('should parse legacy horizon proposal via process_schema fallback', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Generate the legacy horizon process_schema using the actual schema function.
    // Horizon: no categories, budget not required.
    const horizonProcessSchema = horizonSchema({
      processName: 'Horizon Scanning',
      totalBudget: 50000,
      budgetCapAmount: 50000,
      requireBudget: false,
      categories: [],
    });

    await db
      .update(decisionProcesses)
      .set({ processSchema: horizonProcessSchema })
      .where(eq(decisionProcesses.id, setup.process.id));

    const instanceRecord = await db.query.processInstances.findFirst({
      where: { id: instance.instance.id },
    });

    if (!instanceRecord) {
      throw new Error('Instance record not found');
    }

    const { proposalTemplate: _, ...instanceDataWithoutTemplate } =
      instanceRecord.instanceData as Record<string, unknown>;

    await db
      .update(processInstances)
      .set({ instanceData: instanceDataWithoutTemplate })
      .where(eq(processInstances.id, instance.instance.id));

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Horizon Legacy Proposal' },
    });

    await db
      .update(proposals)
      .set({
        proposalData: {
          title: 'Horizon Legacy Proposal',
          description: 'A horizon scanning project',
          budget: 25000,
          collaborationDocId: null,
        },
      })
      .where(eq(proposals.id, proposal.id));

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    expect(result.proposalData).toMatchObject({
      title: 'Horizon Legacy Proposal',
      description: 'A horizon scanning project',
      budget: { amount: 25000, currency: 'USD' },
    });

    // Verify the proposalTemplate was resolved from process_schema
    expect(result.proposalTemplate).toMatchObject({
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        budget: { type: 'number', maximum: 50000 },
      },
    });
  });

  it('should parse legacy simple proposal via process_schema fallback', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Generate the legacy simple process_schema using the actual schema function.
    // Simple: has categories, budget required.
    const simpleProcessSchema = simpleSchema({
      processName: 'Simple Voting',
      totalBudget: 25000,
      budgetCapAmount: 25000,
      requireBudget: true,
      categories: ['Community', 'Environment'],
    });

    await db
      .update(decisionProcesses)
      .set({ processSchema: simpleProcessSchema })
      .where(eq(decisionProcesses.id, setup.process.id));

    const instanceRecord = await db.query.processInstances.findFirst({
      where: { id: instance.instance.id },
    });

    if (!instanceRecord) {
      throw new Error('Instance record not found');
    }

    const { proposalTemplate: _, ...instanceDataWithoutTemplate } =
      instanceRecord.instanceData as Record<string, unknown>;

    await db
      .update(processInstances)
      .set({ instanceData: instanceDataWithoutTemplate })
      .where(eq(processInstances.id, instance.instance.id));

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Simple Legacy Proposal' },
    });

    await db
      .update(proposals)
      .set({
        proposalData: {
          title: 'Simple Legacy Proposal',
          description: 'A simple voting proposal',
          budget: 12000,
          category: 'Community',
          collaborationDocId: null,
        },
      })
      .where(eq(proposals.id, proposal.id));

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    expect(result.proposalData).toMatchObject({
      title: 'Simple Legacy Proposal',
      description: 'A simple voting proposal',
      budget: { amount: 12000, currency: 'USD' },
      category: ['Community'],
    });

    // Verify the proposalTemplate was resolved from process_schema.
    // Legacy templates retain their enum format in the schema.
    expect(result.proposalTemplate).toMatchObject({
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        budget: { type: 'number', maximum: 25000 },
        category: {
          type: ['string', 'null'],
          enum: ['Community', 'Environment', null],
        },
      },
    });
  });

  it('should normalize legacy plain-number budget to {amount, currency} object', async ({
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
      proposalData: { title: 'Plain Number Budget' },
    });

    // Simulate a legacy proposal where budget was stored as a plain number
    // (the shape legacy schemas produce with budget: { type: 'number' })
    await db
      .update(proposals)
      .set({
        proposalData: {
          title: 'Plain Number Budget',
          description: 'Budget stored as raw number',
          budget: 3000,
          collaborationDocId: null,
        },
      })
      .where(eq(proposals.id, proposal.id));

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    // Plain number should be normalized to { amount, currency: 'USD' }
    expect(result.proposalData).toMatchObject({
      title: 'Plain Number Budget',
      budget: { amount: 3000, currency: 'USD' },
    });
  });

  it('should allow org admin without profile access via org-level fallback', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    // grantAccess: false means the setup creator has no profile-level access,
    // but as the org creator they have the org Admin role which has decisions: READ
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: false,
    });

    const { instance } = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.id,
      proposalData: { title: 'Org Admin Fallback Proposal' },
      seedCollabDoc: true,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    expect(result.proposalData).toMatchObject({
      title: 'Org Admin Fallback Proposal',
    });
  });

  it('should allow org member without profile access via org-level fallback', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: false,
    });

    const { instance } = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.id,
      proposalData: { title: 'Org Member Fallback Proposal' },
      seedCollabDoc: true,
    });

    await db
      .update(proposals)
      .set({ status: ProposalStatus.SUBMITTED })
      .where(eq(proposals.id, proposal.id));

    // Member has no profile-level access (instanceProfileIds: []),
    // but the org Member role has decisions: READ so the fallback should pass
    const memberUser = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [],
    });

    const caller = await createAuthenticatedCaller(memberUser.email);

    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    expect(result.proposalData).toMatchObject({
      title: 'Org Member Fallback Proposal',
    });
  });

  it('should allow user with profile access who is not in the organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: false,
    });

    const { instance, profileId } = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.id,
      proposalData: { title: 'Cross-Org Profile Access Proposal' },
      seedCollabDoc: true,
    });

    await db
      .update(proposals)
      .set({ status: ProposalStatus.SUBMITTED })
      .where(eq(proposals.id, proposal.id));

    // Create a user in a different org, then grant them profile-level access
    // to the first setup's instance — they are NOT in setup's org
    const otherSetup = await testData.createDecisionSetup({
      instanceCount: 0,
    });

    await testData.grantProfileAccess(
      profileId,
      otherSetup.user.id,
      otherSetup.userEmail,
      false,
    );

    const caller = await createAuthenticatedCaller(otherSetup.userEmail);

    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    expect(result.proposalData).toMatchObject({
      title: 'Cross-Org Profile Access Proposal',
    });
  });

  it('should throw UNAUTHORIZED when user is not in the organization and has no profile access', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: false,
    });

    const { instance } = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.id,
      proposalData: { title: 'Unauthorized Proposal' },
    });

    // Mark as submitted so the draft gate doesn't mask the auth error
    await db
      .update(proposals)
      .set({ status: ProposalStatus.SUBMITTED })
      .where(eq(proposals.id, proposal.id));

    // Create a separate setup — this user belongs to a different organization
    const otherSetup = await testData.createDecisionSetup({
      instanceCount: 0,
    });

    const caller = await createAuthenticatedCaller(otherSetup.userEmail);

    await expect(
      caller.decision.getProposal({ profileId: proposal.profileId }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('should return proposal with attachments when attachments exist', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a proposal
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: {
        title: 'Proposal With Attachments',
      },
      seedCollabDoc: true,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const uploadResult = await uploadProposalAttachmentForTest({
      caller,
      proposalId: proposal.id,
      fileName: 'test-attachment.png',
    });

    expect(uploadResult.id).toBeDefined();
    expect(uploadResult.fileName).toBe('test-attachment.png');

    // Fetch the proposal and verify attachments are included
    const result = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    expect(result.attachments).toBeDefined();
    expect(result.attachments).toHaveLength(1);

    const [attachment] = result.attachments ?? [];
    expect(attachment).toMatchObject({
      attachmentId: uploadResult.id,
      proposalId: proposal.id,
      attachment: {
        fileName: 'test-attachment.png',
        mimeType: 'image/png',
        url: expect.stringContaining('http'),
      },
    });
  });

  it('should allow draft author to access their own draft proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a member who submits a draft proposal
    const submitter = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    // createProposal creates in DRAFT status by default
    const proposal = await testData.createProposal({
      userEmail: submitter.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'My Draft Proposal' },
      seedCollabDoc: true,
    });

    // Verify it's actually a draft
    const [dbProposal] = await db
      .select({ status: proposals.status })
      .from(proposals)
      .where(eq(proposals.id, proposal.id));
    expect(dbProposal?.status).toBe(ProposalStatus.DRAFT);

    // Draft author should be able to access their own draft
    const submitterCaller = await createAuthenticatedCaller(submitter.email);
    const result = await submitterCaller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    expect(result.status).toBe(ProposalStatus.DRAFT);
  });

  it('should throw NotFoundError when non-author tries to access a draft proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create two members: one submits a draft, the other tries to view it
    const [submitter, viewer] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
    ]);

    // Submitter creates a draft proposal
    const proposal = await testData.createProposal({
      userEmail: submitter.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Secret Draft' },
    });

    // Non-author should get a NotFoundError when trying to view the draft
    const viewerCaller = await createAuthenticatedCaller(viewer.email);
    await expect(
      viewerCaller.decision.getProposal({
        profileId: proposal.profileId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it("returns another person's draft develop entry to an instance admin", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, entry } = await createDraftDevelopEntry(testData);
    const adminCaller = await createAuthenticatedCaller(setup.userEmail);

    const result = await adminCaller.decision.getProposal({
      profileId: entry.profileId,
    });

    expect(result.id).toBe(entry.id);
    expect(result.status).toBe(ProposalStatus.DRAFT);
  });

  it("lets an instance admin who is not a member edit and advance another person's draft develop entry", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, entry } =
      await createDraftDevelopEntry(testData);
    await addResultsPhase({ instanceId });
    const author = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const ordinaryDraft = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: instanceId,
      proposalData: { title: 'Ordinary draft' },
    });
    const adminCaller = await createAuthenticatedCaller(setup.userEmail);

    const adminView = await adminCaller.decision.getProposal({
      profileId: entry.profileId,
    });
    expect(adminView.isEditable).toBe(true);

    await expect(
      adminCaller.decision.updateProposal({
        proposalId: entry.id,
        data: { title: 'Edited by an admin' },
      }),
    ).resolves.toMatchObject({ id: entry.id });

    const submitted = await adminCaller.decision.submitDevelopedProposal({
      proposalId: entry.id,
    });
    expect(submitted.status).toBe(ProposalStatus.SUBMITTED);

    await expect(
      adminCaller.decision.getProposal({ profileId: ordinaryDraft.profileId }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it("hides another person's ordinary draft from an instance admin", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await createDraftDevelopEntry(testData);
    const author = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const ordinaryDraft = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: instanceId,
      proposalData: { title: 'Ordinary draft' },
    });
    const adminCaller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      adminCaller.decision.getProposal({ profileId: ordinaryDraft.profileId }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('hides a draft develop entry from a member who is not its author', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, entry } = await createDraftDevelopEntry(testData);
    const otherMember = await createDevelopProposalsMember({ testData, setup });
    const otherCaller = await createAuthenticatedCaller(otherMember.email);

    await expect(
      otherCaller.decision.getProposal({ profileId: entry.profileId }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('should allow non-author to access a submitted (non-draft) proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create two members
    const [submitter, viewer] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [instance.profileId],
      }),
    ]);

    // Submitter creates and submits a proposal
    const proposal = await testData.createProposal({
      userEmail: submitter.email,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Public Submitted Proposal' },
      seedCollabDoc: true,
    });

    const submitterCaller = await createAuthenticatedCaller(submitter.email);
    await submitterCaller.decision.submitProposal({
      proposalId: proposal.id,
    });

    // Non-author should be able to view submitted proposals
    const viewerCaller = await createAuthenticatedCaller(viewer.email);
    const result = await viewerCaller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(result.id).toBe(proposal.id);
    expect(result.status).toBe(ProposalStatus.SUBMITTED);
  });
});

describeDecisionAccessTierGating('getProposal', {
  noJwtNonPublic: accessTierGatingCell(
    'admits no-JWT caller past the tier gate',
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
        proposalData: { title: 'gating' },
      });

      const caller = await callers.noJwt();

      await expectPassesAccessTierGate(
        caller.decision.getProposal({ profileId: proposal.profileId }),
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
        proposalData: { title: 'gating' },
      });

      const caller = await callers.anonJwt();

      await expectPassesAccessTierGate(
        caller.decision.getProposal({ profileId: proposal.profileId }),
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
        proposalData: { title: 'gating' },
      });

      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(
        caller.decision.getProposal({ profileId: proposal.profileId }),
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller past the tier gate',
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
        proposalData: { title: 'gating' },
      });

      const caller = await callers.networkJwt(setup.userEmail);

      await expectPassesAccessTierGate(
        caller.decision.getProposal({ profileId: proposal.profileId }),
      );
    },
  ),
});

describe.concurrent('getProposal: form schema rows', () => {
  it('given one proposal on a row and one without, when they are read, then each carries its own template', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceTemplate,
    });
    const processInstanceId = setup.instance.instance.id;
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const row = await insertFormSchema({
      processInstanceId,
      name: 'Ballot entry',
      schema: entrySchema,
    });

    const [onRow, onInstance] = await Promise.all([
      testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId,
        proposalData: { title: 'On the row' },
        seedCollabDoc: true,
      }),
      testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId,
        proposalData: { title: 'On the instance template' },
        seedCollabDoc: true,
      }),
    ]);
    await attachFormSchema(onRow.id, row.id);

    const [readOnRow, readOnInstance] = await Promise.all([
      caller.decision.getProposal({ profileId: onRow.profileId }),
      caller.decision.getProposal({ profileId: onInstance.profileId }),
    ]);

    expect(readOnRow.formSchemaId).toBe(row.id);
    expect(readOnRow.proposalTemplate).toEqual(entrySchema);
    expect(readOnInstance.formSchemaId).toBeNull();
    expect(readOnInstance.proposalTemplate).toEqual(instanceTemplate);
  });
});
