import { createDecisionRole, setProcessVisibility } from '@op/common';
import {
  TestDecisionsDataManager,
  setAnonymousParticipation,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  ProcessStatus,
  ProposalStatus,
  processInstances,
  profileUsers,
  profiles,
  proposals,
} from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { platformAdminRouter } from '.';
import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const gatingInput = {
  instanceId: crypto.randomUUID(),
  phaseId: 'initial',
  reviewerProfileId: crypto.randomUUID(),
  proposalIds: [crypto.randomUUID()],
};

describeAccessTierGating('platform.admin.assignReviews', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.platform.admin.assignReviews(gatingInput),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.platform.admin.assignReviews(gatingInput),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expect(
        caller.platform.admin.assignReviews(gatingInput),
      ).rejects.toMatchObject({
        cause: { name: 'UnauthorizedError' },
      });
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.platform.admin.assignReviews(gatingInput),
      );
    },
  ),
});

describe.concurrent('platform.admin.assignReviews', () => {
  const createCaller = createCallerFactory(platformAdminRouter);

  const createSetupWithProposal = async (
    taskId: string,
    onTestFinished: ConstructorParameters<typeof TestDecisionsDataManager>[1],
  ) => {
    const testData = new TestDecisionsDataManager(taskId, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      status: ProcessStatus.PUBLISHED,
    });
    const instanceId = setup.instance.instance.id;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: `Proposal ${taskId}` },
      status: ProposalStatus.SUBMITTED,
    });

    const phaseId = setup.instance.instance.currentStateId ?? 'initial';
    const decisionProfileId = setup.instance.profileId;

    // Eligible reviewer: decision-profile member holding a role with the
    // REVIEW capability. (The setup user acts as the org profile when
    // creating the proposal, so the org profile is the author.)
    const reviewerRole = await createDecisionRole({
      name: 'Reviewer',
      profileId: decisionProfileId,
      permissions: {
        decisions: {
          type: 'decision',
          value: {
            create: false,
            read: true,
            update: false,
            delete: false,
            admin: false,
            inviteMembers: false,
            review: true,
            submitProposals: true,
            vote: false,
            developProposals: false,
          },
        },
      },
    });
    const reviewer = await testData.createMemberUser({
      organization: { id: setup.organization.id },
      instanceProfileIds: [decisionProfileId],
      roleIds: { [decisionProfileId]: reviewerRole.id },
    });

    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));

    return { setup, testData, instanceId, proposal, phaseId, caller, reviewer };
  };

  it('creates assignments, is idempotent, and shows up in the listing', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, proposal, phaseId, caller, reviewer } =
      await createSetupWithProposal(task.id, onTestFinished);

    const reviewerProfileId = reviewer.profileId;

    const first = await caller.assignReviews({
      instanceId,
      phaseId,
      reviewerProfileId,
      proposalIds: [proposal.id],
    });
    expect(first.createdCount).toBe(1);

    // Re-running does not duplicate assignments.
    const second = await caller.assignReviews({
      instanceId,
      phaseId,
      reviewerProfileId,
      proposalIds: [proposal.id],
    });
    expect(second.createdCount).toBe(0);

    const listing = await caller.listDecisionReviewAssignments({
      instanceId,
      phaseId,
    });

    expect(listing.totalAssignments).toBe(1);
    expect(listing.reviewers).toHaveLength(1);
    const rollup = listing.reviewers[0]!;
    expect(rollup.profile.id).toBe(reviewerProfileId);
    expect(rollup.assignedCount).toBe(1);
    expect(rollup.submittedCount).toBe(0);
    expect(rollup.assignments[0]?.proposalId).toBe(proposal.id);

    // Dialog candidates come back too.
    expect(listing.proposals.map((p) => p.id)).toContain(proposal.id);
  });

  it('hides the profile link of an anonymous submitter in the admin listing', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, testData, instanceId, phaseId, caller, reviewer } =
      await createSetupWithProposal(task.id, onTestFinished);

    const decisionProfileId = setup.instance.profileId;
    const submitterRole = await createDecisionRole({
      name: 'Submitter',
      profileId: decisionProfileId,
      permissions: {
        decisions: {
          type: 'decision',
          value: {
            create: false,
            read: true,
            update: false,
            delete: false,
            admin: false,
            inviteMembers: false,
            review: false,
            submitProposals: true,
            vote: false,
            developProposals: false,
          },
        },
      },
    });
    const submitter = await testData.createMemberUser({
      organization: { id: setup.organization.id },
      instanceProfileIds: [decisionProfileId],
      roleIds: { [decisionProfileId]: submitterRole.id },
    });

    const anonymousProposal = await testData.createProposal({
      userEmail: submitter.email,
      processInstanceId: instanceId,
      proposalData: { title: `Anonymous proposal ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });
    await setAnonymousParticipation(instanceId);
    await setProcessVisibility({
      user: submitter.user,
      input: { processInstanceId: instanceId, isAnonymous: true },
    });

    await caller.assignReviews({
      instanceId,
      phaseId,
      reviewerProfileId: reviewer.profileId,
      proposalIds: [anonymousProposal.id],
    });

    const listing = await caller.listDecisionReviewAssignments({
      instanceId,
      phaseId,
    });

    const assignment = listing.reviewers
      .flatMap((rollup) => rollup.assignments)
      .find((row) => row.proposalId === anonymousProposal.id);
    expect(assignment?.author).toMatchObject({
      name: '',
      slug: '',
      participantNumber: expect.any(Number),
    });

    const candidate = listing.proposals.find(
      (proposalRow) => proposalRow.id === anonymousProposal.id,
    );
    expect(candidate?.author).toMatchObject({
      name: '',
      slug: '',
      participantNumber: expect.any(Number),
    });
  });

  it('shows an anonymous reviewer by participant number and assigns through that id', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, proposal, phaseId, caller, reviewer } =
      await createSetupWithProposal(task.id, onTestFinished);
    await setAnonymousParticipation(instanceId);
    await setProcessVisibility({
      user: reviewer.user,
      input: { processInstanceId: instanceId, isAnonymous: true },
    });

    const before = await caller.listDecisionReviewAssignments({
      instanceId,
      phaseId,
    });
    expect(JSON.stringify(before)).not.toContain(reviewer.profileId);
    expect(JSON.stringify(before)).not.toContain(reviewer.email);
    const candidate = before.eligibleReviewers.find(
      (row) => row.participantNumber !== undefined,
    );
    expect(candidate).toMatchObject({
      name: '',
      slug: '',
      contact: null,
      participantNumber: expect.any(Number),
    });
    if (!candidate) {
      throw new Error('Expected the anonymous reviewer among the candidates');
    }

    const created = await caller.assignReviews({
      instanceId,
      phaseId,
      reviewerProfileId: candidate.id,
      proposalIds: [proposal.id],
    });
    expect(created.createdCount).toBe(1);

    const [assignment] = await db.query.proposalReviewAssignments.findMany({
      where: { proposalId: proposal.id },
      columns: { reviewerProfileId: true },
    });
    expect(assignment?.reviewerProfileId).toBe(reviewer.profileId);

    const after = await caller.listDecisionReviewAssignments({
      instanceId,
      phaseId,
    });
    expect(JSON.stringify(after)).not.toContain(reviewer.profileId);
    expect(after.reviewers[0]?.profile).toMatchObject({
      id: candidate.id,
      name: '',
      participantNumber: candidate.participantNumber,
    });
  });

  it('keeps an organization author named when one of its members is anonymous', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, testData, instanceId, proposal, phaseId, caller, reviewer } =
      await createSetupWithProposal(task.id, onTestFinished);
    const orgMember = await testData.createMemberUser({
      organization: { id: setup.organization.id },
      instanceProfileIds: [setup.instance.profileId],
    });
    await db.insert(profileUsers).values({
      authUserId: orgMember.authUserId,
      profileId: setup.organization.profileId,
      email: orgMember.email,
      name: 'Anonymous organization member',
    });
    await setAnonymousParticipation(instanceId);
    await setProcessVisibility({
      user: orgMember.user,
      input: { processInstanceId: instanceId, isAnonymous: true },
    });
    await caller.assignReviews({
      instanceId,
      phaseId,
      reviewerProfileId: reviewer.profileId,
      proposalIds: [proposal.id],
    });

    const listing = await caller.listDecisionReviewAssignments({
      instanceId,
      phaseId,
    });

    const assigned = listing.reviewers[0]?.assignments[0]?.author;
    const candidate = listing.proposals.find(
      (row) => row.id === proposal.id,
    )?.author;
    for (const author of [assigned, candidate]) {
      expect(author).toMatchObject({ participantNumber: null });
      expect(author?.name).not.toBe('');
    }
  });

  it('refuses the real profile id of an anonymous reviewer', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, proposal, phaseId, caller, reviewer } =
      await createSetupWithProposal(task.id, onTestFinished);
    await setAnonymousParticipation(instanceId);
    await setProcessVisibility({
      user: reviewer.user,
      input: { processInstanceId: instanceId, isAnonymous: true },
    });

    await expect(
      caller.assignReviews({
        instanceId,
        phaseId,
        reviewerProfileId: reviewer.profileId,
        proposalIds: [proposal.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('resolves titles from the proposal profile, not stale proposalData', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, proposal, phaseId, caller, reviewer } =
      await createSetupWithProposal(task.id, onTestFinished);

    // Edits write the title only to the proposal's profile (updateProposal
    // strips it from proposalData), so proposalData.title goes stale.
    const editedTitle = `Edited title ${task.id}`;
    await db
      .update(profiles)
      .set({ name: editedTitle })
      .where(eq(profiles.id, proposal.profileId));
    const { title: _stale, ...dataWithoutTitle } =
      proposal.proposalData as Record<string, unknown>;
    await db
      .update(proposals)
      .set({ proposalData: dataWithoutTitle })
      .where(eq(proposals.id, proposal.id));

    await caller.assignReviews({
      instanceId,
      phaseId,
      reviewerProfileId: reviewer.profileId,
      proposalIds: [proposal.id],
    });

    const listing = await caller.listDecisionReviewAssignments({
      instanceId,
      phaseId,
    });

    expect(listing.reviewers[0]?.assignments[0]?.proposalTitle).toBe(
      editedTitle,
    );
    expect(listing.proposals.find((p) => p.id === proposal.id)?.title).toBe(
      editedTitle,
    );
  });

  it('never assigns a reviewer their own proposal', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, phaseId, caller, reviewer } =
      await createSetupWithProposal(task.id, onTestFinished);

    // The reviewer authors a proposal of their own.
    const ownProposal = await testData.createProposal({
      userEmail: reviewer.email,
      processInstanceId: instanceId,
      proposalData: { title: `Own proposal ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });

    const result = await caller.assignReviews({
      instanceId,
      phaseId,
      reviewerProfileId: reviewer.profileId,
      proposalIds: [ownProposal.id],
    });

    expect(result.createdCount).toBe(0);
  });

  // The phase-pool invariant lives in `assignReviewsToReviewer`, so the
  // platform path enforces it too — a row hidden from the read model can no
  // longer be created here.

  it('rejects a draft proposal', async ({ task, onTestFinished }) => {
    const { instanceId, proposal, phaseId, caller, reviewer } =
      await createSetupWithProposal(task.id, onTestFinished);

    await db
      .update(proposals)
      .set({ status: ProposalStatus.DRAFT })
      .where(eq(proposals.id, proposal.id));

    await expect(
      caller.assignReviews({
        instanceId,
        phaseId,
        reviewerProfileId: reviewer.profileId,
        proposalIds: [proposal.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('rejects a moderation-detached proposal', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, proposal, phaseId, caller, reviewer } =
      await createSetupWithProposal(task.id, onTestFinished);

    await db
      .update(proposals)
      .set({ moderationDetachedAt: new Date().toISOString() })
      .where(eq(proposals.id, proposal.id));

    await expect(
      caller.assignReviews({
        instanceId,
        phaseId,
        reviewerProfileId: reviewer.profileId,
        proposalIds: [proposal.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('rejects the whole request when only some ids are valid', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, proposal, phaseId, caller, reviewer } =
      await createSetupWithProposal(task.id, onTestFinished);

    await expect(
      caller.assignReviews({
        instanceId,
        phaseId,
        reviewerProfileId: reviewer.profileId,
        proposalIds: [proposal.id, crypto.randomUUID()],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    const listing = await caller.listDecisionReviewAssignments({
      instanceId,
      phaseId,
    });
    expect(listing.totalAssignments).toBe(0);
  });

  it('rejects a reviewer without the REVIEW capability', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, instanceId, proposal, phaseId, caller } =
      await createSetupWithProposal(task.id, onTestFinished);

    await expect(() =>
      caller.assignReviews({
        instanceId,
        phaseId,
        // The org profile is not a decision member with REVIEW.
        reviewerProfileId: setup.organization.profileId,
        proposalIds: [proposal.id],
      }),
    ).rejects.toMatchObject({
      cause: { name: 'ValidationError' },
    });
  });

  it('rejects an unknown phase id', async ({ task, onTestFinished }) => {
    const { instanceId, proposal, caller, reviewer } =
      await createSetupWithProposal(task.id, onTestFinished);

    await expect(() =>
      caller.assignReviews({
        instanceId,
        phaseId: 'not-a-real-phase',
        reviewerProfileId: reviewer.profileId,
        proposalIds: [proposal.id],
      }),
    ).rejects.toMatchObject({
      cause: { name: 'ValidationError' },
    });
  });

  it('rejects assignment into a completed phase', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, proposal, phaseId, caller, reviewer } =
      await createSetupWithProposal(task.id, onTestFinished);

    // Advance the instance past the target phase so it counts as completed.
    await db
      .update(processInstances)
      .set({ currentStateId: 'final' })
      .where(eq(processInstances.id, instanceId));

    await expect(() =>
      caller.assignReviews({
        instanceId,
        phaseId,
        reviewerProfileId: reviewer.profileId,
        proposalIds: [proposal.id],
      }),
    ).rejects.toMatchObject({
      cause: { name: 'ValidationError' },
    });
  });

  it('throws for proposals outside the instance', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, phaseId, caller, reviewer } =
      await createSetupWithProposal(task.id, onTestFinished);

    await expect(() =>
      caller.assignReviews({
        instanceId,
        phaseId,
        reviewerProfileId: reviewer.profileId,
        proposalIds: [crypto.randomUUID()],
      }),
    ).rejects.toThrow();
  });
});
