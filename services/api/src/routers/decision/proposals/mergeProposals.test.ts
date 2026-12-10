import {
  aggregateProposalMetrics,
  assertProposalEngagementAccess,
} from '@op/common';
import { MERGE_NOTE_MAX_LENGTH } from '@op/common/client';
import {
  TestDecisionsDataManager,
  TestReviewsDataManager,
  createReviewAssignment,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProposalRelationshipType,
  ProposalReviewAssignmentStatus,
  ProposalStatus,
  Visibility,
  eventOutbox,
  proposalRelationships,
  proposals,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, isNull, sql } from 'drizzle-orm';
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

/**
 * Two proposals in one instance, both SHORTLISTED rather than SUBMITTED so the
 * assertions can show status is never touched.
 */
async function createMergeableProposals(testData: TestDecisionsDataManager) {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const instanceId = setup.instance.instance.id;

  const [source, target, caller] = await Promise.all([
    testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Source Proposal', description: 'Merges away' },
      status: ProposalStatus.SHORTLISTED,
    }),
    testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Target Proposal', description: 'Survives' },
      status: ProposalStatus.SHORTLISTED,
    }),
    createAuthenticatedCaller(setup.userEmail),
  ]);

  return { setup, instanceId, source, target, caller };
}

async function createProposalsUnderReview(
  taskId: string,
  onTestFinished: ConstructorParameters<typeof TestReviewsDataManager>[1],
) {
  const testData = new TestReviewsDataManager(taskId, onTestFinished);
  const source = await testData.createReviewAssignment({
    title: 'Source under review',
  });
  const target = await testData.createReviewAssignment({
    context: source.context,
    title: 'Target under review',
  });
  const caller = await createAuthenticatedCaller(
    source.context.defaultReviewer.email,
  );

  return {
    testData,
    context: source.context,
    instanceId: source.context.instance.instance.id,
    source,
    target,
    caller,
  };
}

async function readAssignments(proposalId: string) {
  return db.query.proposalReviewAssignments.findMany({
    where: { proposalId },
    columns: { id: true, status: true, phaseId: true },
  });
}

async function readStatus(proposalId: string) {
  const row = await db.query.proposals.findFirst({
    where: { id: proposalId },
    columns: { status: true },
  });
  return row?.status;
}

describe.concurrent('mergeProposals', () => {
  it('records the edge and leaves both statuses alone', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, source, target, caller } =
      await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    // Supersession is not a status, so the source keeps the one it had.
    expect(await readStatus(source.id)).toBe(ProposalStatus.SHORTLISTED);
    // The target is untouched — merging is a link, not a transfer.
    expect(await readStatus(target.id)).toBe(ProposalStatus.SHORTLISTED);

    const [edge] = await db
      .select()
      .from(proposalRelationships)
      .where(eq(proposalRelationships.sourceProposalId, source.id));

    expect(edge).toMatchObject({
      targetProposalId: target.id,
      relationshipType: 'merged',
      // The exclusion predicate correlates on this, so it must be set.
      processInstanceId: instanceId,
    });
  });

  it('writes one proposal/merged outbox row with the edge', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, source, target, caller } =
      await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });
    await expect(
      caller.decision.mergeProposals({
        sourceProposalId: source.id,
        targetProposalId: target.id,
      }),
    ).rejects.toThrow();

    const [edge] = await db
      .select({ id: proposalRelationships.id })
      .from(proposalRelationships)
      .where(eq(proposalRelationships.sourceProposalId, source.id));
    const actor = await db.query.users.findFirst({
      where: { authUserId: setup.user.id },
      columns: { profileId: true },
    });
    const rows = await db
      .select({ payload: eventOutbox.payload })
      .from(eventOutbox)
      .where(
        and(
          eq(eventOutbox.eventName, Events.proposalMerged.name),
          sql`${eventOutbox.payload}->>'relationshipId' = ${edge!.id}`,
        ),
      );
    expect(rows.map(({ payload }) => payload)).toEqual([
      {
        relationshipId: edge!.id,
        actorAuthUserId: setup.user.id,
        sourceProfileId: actor!.profileId,
      },
    ]);
  });

  it('stores the note the admin wrote for the author', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, target, caller } = await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
      note: '  These describe the same garden plot.  ',
    });

    const [edge] = await db
      .select()
      .from(proposalRelationships)
      .where(eq(proposalRelationships.sourceProposalId, source.id));

    expect(edge?.note).toBe('These describe the same garden plot.');
  });

  it('stores NULL rather than an empty note for a blank textarea', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, target, caller } = await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
      note: '   ',
    });

    const [edge] = await db
      .select()
      .from(proposalRelationships)
      .where(eq(proposalRelationships.sourceProposalId, source.id));

    // Distinguishable from an empty note: consumers ask whether a reason exists.
    expect(edge?.note).toBeNull();
  });

  it('rejects a note past the length cap', async ({ task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, target, caller } = await createMergeableProposals(testData);

    await expect(
      caller.decision.mergeProposals({
        sourceProposalId: source.id,
        targetProposalId: target.id,
        note: 'x'.repeat(MERGE_NOTE_MAX_LENGTH + 1),
      }),
    ).rejects.toThrow();
  });

  it('lets the database reject a second live merged edge', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, setup, source, target, caller } =
      await createMergeableProposals(testData);

    const third = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Third Proposal', description: 'Second target' },
      status: ProposalStatus.SHORTLISTED,
    });

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    // Must hold without the service, which is what lets merge skip a guard.
    await expect(
      db.insert(proposalRelationships).values({
        processInstanceId: instanceId,
        sourceProposalId: source.id,
        targetProposalId: third.id,
        relationshipType: ProposalRelationshipType.MERGED,
      }),
    ).rejects.toThrow();
  });

  it('hides the merged proposal from listProposals', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, source, target, caller } =
      await createMergeableProposals(testData);

    const before = await caller.decision.listProposals({
      processInstanceId: instanceId,
    });
    expect(before.items.map((p) => p.id)).toEqual(
      expect.arrayContaining([source.id, target.id]),
    );

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    const after = await caller.decision.listProposals({
      processInstanceId: instanceId,
    });
    const ids = after.items.map((p) => p.id);
    expect(ids).not.toContain(source.id);
    expect(ids).toContain(target.id);
    expect(after.total).toBe(before.total - 1);
  });

  it('stays hidden even when the caller filters for the status it kept', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, source, target, caller } =
      await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    // Asking for the status it kept is how a caller would reach around the
    // filter if it were bypassable.
    const result = await caller.decision.listProposals({
      processInstanceId: instanceId,
      status: ProposalStatus.SHORTLISTED,
    });

    expect(result.items.map((proposal) => proposal.id)).toEqual([target.id]);
  });

  it('rejects merging a proposal into itself', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, caller } = await createMergeableProposals(testData);

    await expect(
      caller.decision.mergeProposals({
        sourceProposalId: source.id,
        targetProposalId: source.id,
      }),
    ).rejects.toThrow(/cannot be merged into itself/i);
  });

  it('rejects merging a proposal that is already merged', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, setup, source, target, caller } =
      await createMergeableProposals(testData);

    const third = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Third Proposal', description: 'Another target' },
      status: ProposalStatus.SHORTLISTED,
    });

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    await expect(
      caller.decision.mergeProposals({
        sourceProposalId: source.id,
        targetProposalId: third.id,
      }),
    ).rejects.toThrow(/already been merged/i);
  });

  it('rejects merging into a proposal that is itself merged', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, setup, source, target, caller } =
      await createMergeableProposals(testData);

    const third = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Third Proposal', description: 'Chained' },
      status: ProposalStatus.SHORTLISTED,
    });

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    await expect(
      caller.decision.mergeProposals({
        sourceProposalId: third.id,
        targetProposalId: source.id,
      }),
    ).rejects.toThrow(/itself been merged/i);
  });

  it('merges a proposal that has proposals merged into it, forming a chain', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, setup, source, target, caller } =
      await createMergeableProposals(testData);

    const third = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Third Proposal', description: 'Final survivor' },
      status: ProposalStatus.SHORTLISTED,
    });

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });
    await caller.decision.mergeProposals({
      sourceProposalId: target.id,
      targetProposalId: third.id,
    });

    // Every proposal with an outgoing edge leaves the listing, so a chain
    // resolves to its one live end without anything traversing it.
    const result = await caller.decision.listProposals({
      processInstanceId: instanceId,
    });

    expect(result.items.map((proposal) => proposal.id)).toEqual([third.id]);
  });

  it('rejects merging a draft proposal', async ({ task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, setup, target, caller } =
      await createMergeableProposals(testData);

    const draft = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Draft Proposal', description: 'Not submitted' },
    });

    await expect(
      caller.decision.mergeProposals({
        sourceProposalId: draft.id,
        targetProposalId: target.id,
      }),
    ).rejects.toThrow(/draft proposal cannot be merged/i);
  });

  it('rejects merging across decisions', async ({ task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, caller } = await createMergeableProposals(testData);

    const otherSetup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const otherProposal = await testData.createProposal({
      userEmail: otherSetup.userEmail,
      processInstanceId: otherSetup.instance.instance.id,
      proposalData: { title: 'Elsewhere', description: 'Different decision' },
      status: ProposalStatus.SHORTLISTED,
    });

    await expect(
      caller.decision.mergeProposals({
        sourceProposalId: source.id,
        targetProposalId: otherProposal.id,
      }),
    ).rejects.toThrow(/same decision/i);
  });

  it('rejects a non-admin member of the decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, source, target } = await createMergeableProposals(testData);

    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const memberCaller = await createAuthenticatedCaller(member.email);

    await expect(
      memberCaller.decision.mergeProposals({
        sourceProposalId: source.id,
        targetProposalId: target.id,
      }),
    ).rejects.toThrow();

    // The source is untouched — a failed authz check must not partially apply.
    expect(await readStatus(source.id)).toBe(ProposalStatus.SHORTLISTED);
  });

  it("rejects the source's author, who is admin of the proposal but not the decision", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, target } =
      await createMergeableProposals(testData);

    const author = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const [source, authorCaller] = await Promise.all([
      testData.createProposal({
        userEmail: author.email,
        processInstanceId: instanceId,
        proposalData: { title: 'Author Proposal', description: 'Mine' },
        status: ProposalStatus.SHORTLISTED,
      }),
      createAuthenticatedCaller(author.email),
    ]);

    await expect(
      authorCaller.decision.mergeProposals({
        sourceProposalId: source.id,
        targetProposalId: target.id,
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });

    const [edge] = await db
      .select()
      .from(proposalRelationships)
      .where(eq(proposalRelationships.sourceProposalId, source.id));
    expect(edge).toBeUndefined();
  });
});

describe.concurrent('mergeProposals and review assignments', () => {
  it("deletes the source's pending assignment in the current phase", async ({
    task,
    onTestFinished,
  }) => {
    const { source, target, caller } = await createProposalsUnderReview(
      task.id,
      onTestFinished,
    );

    await caller.decision.mergeProposals({
      sourceProposalId: source.proposal.id,
      targetProposalId: target.proposal.id,
    });

    expect(await readAssignments(source.proposal.id)).toEqual([]);
  });

  it('keeps assignments a reviewer has started or finished', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, context, instanceId, source, target, caller } =
      await createProposalsUnderReview(task.id, onTestFinished);

    const startedStatuses = Object.values(
      ProposalReviewAssignmentStatus,
    ).filter((status) => status !== ProposalReviewAssignmentStatus.PENDING);

    const started = await Promise.all(
      startedStatuses.map(async (status) => {
        const reviewer = await testData.createReviewer(context);
        return createReviewAssignment({
          processInstanceId: instanceId,
          proposalId: source.proposal.id,
          reviewerProfileId: reviewer.profileId,
          status,
        });
      }),
    );

    await caller.decision.mergeProposals({
      sourceProposalId: source.proposal.id,
      targetProposalId: target.proposal.id,
    });

    const remaining = await readAssignments(source.proposal.id);
    expect(remaining.map((row) => row.id).sort()).toEqual(
      started.map((row) => row.id).sort(),
    );
  });

  it('keeps pending assignments in another phase', async ({
    task,
    onTestFinished,
  }) => {
    const { context, instanceId, source, target, caller } =
      await createProposalsUnderReview(task.id, onTestFinished);

    const otherPhase = await createReviewAssignment({
      processInstanceId: instanceId,
      proposalId: source.proposal.id,
      reviewerProfileId: context.defaultReviewer.profileId,
      phaseId: 'submission',
    });

    await caller.decision.mergeProposals({
      sourceProposalId: source.proposal.id,
      targetProposalId: target.proposal.id,
    });

    expect(await readAssignments(source.proposal.id)).toEqual([
      {
        id: otherPhase.id,
        status: ProposalReviewAssignmentStatus.PENDING,
        phaseId: 'submission',
      },
    ]);
  });

  it("leaves the target's assignments alone", async ({
    task,
    onTestFinished,
  }) => {
    const { source, target, caller } = await createProposalsUnderReview(
      task.id,
      onTestFinished,
    );

    await caller.decision.mergeProposals({
      sourceProposalId: source.proposal.id,
      targetProposalId: target.proposal.id,
    });

    expect(await readAssignments(target.proposal.id)).toEqual([
      {
        id: target.assignment.id,
        status: ProposalReviewAssignmentStatus.PENDING,
        phaseId: 'review',
      },
    ]);
  });

  it('deletes nothing when the merge loses to a concurrent one', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, source, target, caller } =
      await createProposalsUnderReview(task.id, onTestFinished);

    await db.insert(proposalRelationships).values({
      processInstanceId: instanceId,
      sourceProposalId: source.proposal.id,
      targetProposalId: target.proposal.id,
      relationshipType: ProposalRelationshipType.MERGED,
    });

    await expect(
      caller.decision.mergeProposals({
        sourceProposalId: source.proposal.id,
        targetProposalId: target.proposal.id,
      }),
    ).rejects.toThrow(/already been merged/i);

    expect(await readAssignments(source.proposal.id)).toEqual([
      {
        id: source.assignment.id,
        status: ProposalReviewAssignmentStatus.PENDING,
        phaseId: 'review',
      },
    ]);
  });
});

describe.concurrent('unmergeProposal', () => {
  it('returns the proposal to the listing with its original status and drops the edge', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, source, target, caller } =
      await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });
    await caller.decision.unmergeProposal({
      sourceProposalId: source.id,
    });

    // The status it held before the merge; no re-triage after an unmerge.
    expect(await readStatus(source.id)).toBe(ProposalStatus.SHORTLISTED);

    const liveEdges = await db
      .select()
      .from(proposalRelationships)
      .where(
        and(
          eq(proposalRelationships.sourceProposalId, source.id),
          isNull(proposalRelationships.deletedAt),
        ),
      );
    expect(liveEdges).toHaveLength(0);

    const listed = await caller.decision.listProposals({
      processInstanceId: instanceId,
    });
    expect(listed.items.map((p) => p.id)).toContain(source.id);
  });

  it('allows re-merging the same pair after an unmerge', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, target, caller } = await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });
    await caller.decision.unmergeProposal({
      sourceProposalId: source.id,
    });
    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    // Both unique indexes are partial, so the soft-deleted edge doesn't block.
    const liveEdges = await db
      .select()
      .from(proposalRelationships)
      .where(
        and(
          eq(proposalRelationships.sourceProposalId, source.id),
          isNull(proposalRelationships.deletedAt),
        ),
      );

    expect(liveEdges).toHaveLength(1);
    expect(liveEdges[0]).toMatchObject({ targetProposalId: target.id });
  });

  it('un-hides the source when the target proposal is deleted', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, source, target, caller } =
      await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    // Deleting the survivor cascades the edge away, so the source stops being
    // superseded by something that no longer exists and returns to the listing
    // on its own — no unmerge call needed.
    await db.delete(proposals).where(eq(proposals.id, target.id));

    const result = await caller.decision.listProposals({
      processInstanceId: instanceId,
    });

    expect(result.items.map((proposal) => proposal.id)).toEqual([source.id]);
    expect(await readStatus(source.id)).toBe(ProposalStatus.SHORTLISTED);
  });

  it('rejects unmerging a proposal that was never merged', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, caller } = await createMergeableProposals(testData);

    await expect(
      caller.decision.unmergeProposal({ sourceProposalId: source.id }),
    ).rejects.toThrow();
  });

  it('rejects a non-admin member of the decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, setup, source, target, caller } =
      await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const memberCaller = await createAuthenticatedCaller(member.email);

    await expect(
      memberCaller.decision.unmergeProposal({ sourceProposalId: source.id }),
    ).rejects.toThrow();

    // Undoing a merge is as admin-only as making one: the source stays hidden.
    const result = await caller.decision.listProposals({
      processInstanceId: instanceId,
    });

    expect(result.items.map((proposal) => proposal.id)).toEqual([target.id]);
  });
});

describe.concurrent('listProposalRelationships', () => {
  it('lists what was merged into a proposal when pinning the target', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, target, caller } = await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    const result = await caller.decision.listProposalRelationships({
      targetProposalId: target.id,
    });

    expect(result.items).toHaveLength(1);
    // The far end is the merged-away proposal, not the one that was pinned.
    expect(result.items[0]).toMatchObject({
      relationshipType: 'merged',
      proposal: {
        id: source.id,
        status: ProposalStatus.SHORTLISTED,
        profile: { id: source.profileId },
      },
    });
  });

  it('lists what a proposal was merged into when pinning the source', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, target, caller } = await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    const result = await caller.decision.listProposalRelationships({
      sourceProposalId: source.id,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      proposal: { id: target.id, profile: { id: target.profileId } },
    });
  });

  it('filters to one relationship type in SQL', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, source, target, caller } =
      await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    // A second edge from the same source, of another type.
    const developed = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Developed Entry', description: 'Developed' },
    });
    await db.insert(proposalRelationships).values({
      processInstanceId: instanceId,
      sourceProposalId: source.id,
      targetProposalId: developed.id,
      relationshipType: ProposalRelationshipType.DEVELOPED,
    });

    const [all, merged, developedOnly] = await Promise.all([
      caller.decision.listProposalRelationships({
        sourceProposalId: source.id,
      }),
      caller.decision.listProposalRelationships({
        sourceProposalId: source.id,
        relationshipType: ProposalRelationshipType.MERGED,
      }),
      caller.decision.listProposalRelationships({
        sourceProposalId: source.id,
        relationshipType: ProposalRelationshipType.DEVELOPED,
      }),
    ]);

    expect(all.items).toHaveLength(2);
    expect(merged.items).toMatchObject([
      { relationshipType: 'merged', proposal: { id: target.id } },
    ]);
    expect(developedOnly.items).toMatchObject([
      { relationshipType: 'developed', proposal: { id: developed.id } },
    ]);
  });

  it('rejects pinning both ends or neither', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, target, caller } = await createMergeableProposals(testData);

    await expect(
      caller.decision.listProposalRelationships({
        sourceProposalId: source.id,
        targetProposalId: target.id,
      }),
    ).rejects.toThrow();

    await expect(
      caller.decision.listProposalRelationships({}),
    ).rejects.toThrow();
  });

  it('drops the edge once unmerged', async ({ task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, target, caller } = await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });
    await caller.decision.unmergeProposal({
      sourceProposalId: source.id,
    });

    const result = await caller.decision.listProposalRelationships({
      targetProposalId: target.id,
    });
    expect(result.items).toHaveLength(0);
  });

  it('is readable by a non-admin member of the decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, source, target, caller } =
      await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const memberCaller = await createAuthenticatedCaller(member.email);

    // Read access is enough, even though the merged proposal is hidden from
    // this member's listings.
    const result = await memberCaller.decision.listProposalRelationships({
      targetProposalId: target.id,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      proposal: { id: source.id },
    });
  });

  it('omits a linked proposal the caller could not open', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, source, target, caller } =
      await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    // Read access to the decision doesn't imply read access to every proposal
    // in it. `getProposal` would 404 a hidden proposal for this member, and the
    // profile name exposed by the list is the proposal's title.
    await db
      .update(proposals)
      .set({ visibility: Visibility.HIDDEN })
      .where(eq(proposals.id, source.id));

    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const memberCaller = await createAuthenticatedCaller(member.email);

    const result = await memberCaller.decision.listProposalRelationships({
      targetProposalId: target.id,
    });

    expect(result.items).toEqual([]);
  });

  it('hides relationships on a pinned proposal the caller could not open', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, source, target, caller } =
      await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    // Restricting the *pinned* end, not the far end. Knowing its id shouldn't
    // reveal that it has a merge relationship, or what is linked to it.
    await db
      .update(proposals)
      .set({ visibility: Visibility.HIDDEN })
      .where(eq(proposals.id, target.id));

    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const memberCaller = await createAuthenticatedCaller(member.email);

    await expect(
      memberCaller.decision.listProposalRelationships({
        targetProposalId: target.id,
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('lists a linked proposal only an admin can open', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, target, caller } =
      await createMergeableProposals(testData);

    // Authored by a member, so the admin's access is the instance-admin
    // exception rather than proposal-level access.
    const submitter = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const source = await testData.createProposal({
      userEmail: submitter.email,
      processInstanceId: instanceId,
      proposalData: { title: 'Member Source', description: 'Merges away' },
      status: ProposalStatus.SHORTLISTED,
    });

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    await db
      .update(proposals)
      .set({ visibility: Visibility.HIDDEN })
      .where(eq(proposals.id, source.id));

    const result = await caller.decision.listProposalRelationships({
      targetProposalId: target.id,
    });

    expect(result.items).toMatchObject([{ proposal: { id: source.id } }]);
  });

  it('lists relationships on a pinned proposal for everyone who can open it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, source, caller } =
      await createMergeableProposals(testData);

    // Authored by a member, so one caller reaches it through the
    // instance-admin exception and the other through proposal-level access.
    const submitter = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const target = await testData.createProposal({
      userEmail: submitter.email,
      processInstanceId: instanceId,
      proposalData: { title: 'Member Target', description: 'Survives' },
      status: ProposalStatus.SHORTLISTED,
    });

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    await db
      .update(proposals)
      .set({ visibility: Visibility.HIDDEN })
      .where(eq(proposals.id, target.id));

    const submitterCaller = await createAuthenticatedCaller(submitter.email);
    const [adminResult, authorResult] = await Promise.all([
      caller.decision.listProposalRelationships({
        targetProposalId: target.id,
      }),
      submitterCaller.decision.listProposalRelationships({
        targetProposalId: target.id,
      }),
    ]);

    expect(adminResult.items).toMatchObject([{ proposal: { id: source.id } }]);
    expect(authorResult.items).toMatchObject([{ proposal: { id: source.id } }]);
  });

  it('lists the source of a draft develop entry for an admin who is not its author', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, source, caller } =
      await createMergeableProposals(testData);

    const developer = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const entry = await testData.createProposal({
      userEmail: developer.email,
      processInstanceId: instanceId,
      proposalData: { title: 'Draft Entry', description: 'Developed' },
    });
    await db.insert(proposalRelationships).values({
      processInstanceId: instanceId,
      sourceProposalId: source.id,
      targetProposalId: entry.id,
      relationshipType: ProposalRelationshipType.DEVELOPED,
    });

    const result = await caller.decision.listProposalRelationships({
      targetProposalId: entry.id,
      relationshipType: ProposalRelationshipType.DEVELOPED,
    });

    expect(result.items).toMatchObject([{ proposal: { id: source.id } }]);
  });

  it('rejects a caller with no access to the decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { target } = await createMergeableProposals(testData);

    // Read access is still required; it just no longer has to be admin.
    const outsiderSetup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const outsiderCaller = await createAuthenticatedCaller(
      outsiderSetup.userEmail,
    );

    await expect(
      outsiderCaller.decision.listProposalRelationships({
        targetProposalId: target.id,
      }),
    ).rejects.toThrow();
  });
});

const UNKNOWN_PROPOSAL_ID = '00000000-0000-0000-0000-000000000000';

describeDecisionAccessTierGating('decision.mergeProposals', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.decision.mergeProposals({
          sourceProposalId: UNKNOWN_PROPOSAL_ID,
          targetProposalId: '00000000-0000-0000-0000-000000000001',
        }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.decision.mergeProposals({
          sourceProposalId: UNKNOWN_PROPOSAL_ID,
          targetProposalId: '00000000-0000-0000-0000-000000000001',
        }),
        'anon',
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'rejects out-of-network user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.decision.mergeProposals({
          sourceProposalId: UNKNOWN_PROPOSAL_ID,
          targetProposalId: '00000000-0000-0000-0000-000000000001',
        }),
        'user',
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.decision.mergeProposals({
          sourceProposalId: UNKNOWN_PROPOSAL_ID,
          targetProposalId: '00000000-0000-0000-0000-000000000001',
        }),
      );
    },
  ),
});

describeDecisionAccessTierGating('decision.unmergeProposal', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.decision.unmergeProposal({
          sourceProposalId: UNKNOWN_PROPOSAL_ID,
        }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.decision.unmergeProposal({
          sourceProposalId: UNKNOWN_PROPOSAL_ID,
        }),
        'anon',
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'rejects out-of-network user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.decision.unmergeProposal({
          sourceProposalId: UNKNOWN_PROPOSAL_ID,
        }),
        'user',
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.decision.unmergeProposal({
          sourceProposalId: UNKNOWN_PROPOSAL_ID,
        }),
      );
    },
  ),
});

// `openProcedure`, matching `getProposal`: every tier clears the middleware
// and authorization is the service layer's job, so no cell rejects here. The
// real gate is covered by the read-access tests above.
describeDecisionAccessTierGating('decision.listProposalRelationships', {
  noJwtNonPublic: accessTierGatingCell(
    'admits no-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectPassesAccessTierGate(
        caller.decision.listProposalRelationships({
          targetProposalId: UNKNOWN_PROPOSAL_ID,
        }),
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'admits anon-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectPassesAccessTierGate(
        caller.decision.listProposalRelationships({
          targetProposalId: UNKNOWN_PROPOSAL_ID,
        }),
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'admits out-of-network user-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectPassesAccessTierGate(
        caller.decision.listProposalRelationships({
          targetProposalId: UNKNOWN_PROPOSAL_ID,
        }),
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.decision.listProposalRelationships({
          targetProposalId: UNKNOWN_PROPOSAL_ID,
        }),
      );
    },
  ),
});

describe.concurrent('likes across merged proposals', () => {
  /** `sourceCount` proposals plus the one they merge into, one liker each. */
  async function createLikedProposals(
    testData: TestDecisionsDataManager,
    { sourceCount = 1 }: { sourceCount?: number } = {},
  ) {
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceId = setup.instance.instance.id;

    const createLikeableProposal = (title: string) =>
      testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instanceId,
        proposalData: { title },
        status: ProposalStatus.SUBMITTED,
      });

    const [sources, target, caller] = await Promise.all([
      Promise.all(
        Array.from({ length: sourceCount }, (_, index) =>
          createLikeableProposal(`Contributing idea ${index + 1}`),
        ),
      ),
      createLikeableProposal('Asana + cowork integration'),
      createAuthenticatedCaller(setup.userEmail),
    ]);

    await Promise.all(
      [...sources, target].map(async (proposal) => {
        const liker = await testData.createMemberUser({
          organization: setup.organization,
          instanceProfileIds: [setup.instance.profileId],
        });
        const likerCaller = await createAuthenticatedCaller(liker.email);
        await likerCaller.decision.addProposalRelationship({
          targetProfileId: proposal.profileId,
          relationshipType: 'likes',
        });
      }),
    );

    return { setup, instanceId, sources, target, caller };
  }

  it('sums the likes of every merged proposal into the one they merged into', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, sources, target, caller } = await createLikedProposals(
      testData,
      { sourceCount: 2 },
    );

    const beforeMerge = await caller.decision.getProposal({
      profileId: target.profileId,
    });
    expect(beforeMerge.likesCount).toBe(1);

    for (const source of sources) {
      await caller.decision.mergeProposals({
        sourceProposalId: source.id,
        targetProposalId: target.id,
      });
    }

    const afterMerge = await caller.decision.getProposal({
      profileId: target.profileId,
    });
    expect(afterMerge.likesCount).toBe(3);

    // The card reads the same total, and only the target is still listed.
    const list = await caller.decision.listProposals({
      processInstanceId: instanceId,
    });
    expect(list.items.map((item) => item.id)).toEqual([target.id]);
    expect(list.items[0]?.likesCount).toBe(3);
  });

  it('carries likes through a chain of merges', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, sources, target, caller } = await createLikedProposals(
      testData,
      { sourceCount: 2 },
    );
    const [first, second] = sources;

    await caller.decision.mergeProposals({
      sourceProposalId: first!.id,
      targetProposalId: second!.id,
    });
    await caller.decision.mergeProposals({
      sourceProposalId: second!.id,
      targetProposalId: target.id,
    });

    const [merged, list] = await Promise.all([
      caller.decision.getProposal({ profileId: target.profileId }),
      caller.decision.listProposals({ processInstanceId: instanceId }),
    ]);
    expect(merged.likesCount).toBe(3);
    expect(list.items.map((item) => item.id)).toEqual([target.id]);
    expect(list.items[0]?.likesCount).toBe(3);
  });

  it('leaves out the likes of a hidden proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { sources, target, caller } = await createLikedProposals(testData);
    const [source] = sources;

    await db
      .update(proposals)
      .set({ visibility: Visibility.HIDDEN })
      .where(eq(proposals.id, source!.id));
    await caller.decision.mergeProposals({
      sourceProposalId: source!.id,
      targetProposalId: target.id,
    });

    const merged = await caller.decision.getProposal({
      profileId: target.profileId,
    });
    expect(merged.likesCount).toBe(1);
  });

  it('leaves following alone, which subscribes to one proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { sources, target, caller, setup } =
      await createLikedProposals(testData);
    const [source] = sources;

    const follower = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const followerCaller = await createAuthenticatedCaller(follower.email);
    await followerCaller.decision.addProposalRelationship({
      targetProfileId: source!.profileId,
      relationshipType: 'following',
    });

    await caller.decision.mergeProposals({
      sourceProposalId: source!.id,
      targetProposalId: target.id,
    });

    const merged = await caller.decision.getProposal({
      profileId: target.profileId,
    });
    expect(merged.likesCount).toBe(2);
    expect(merged.followersCount).toBe(0);
  });

  it('hands the likes back when the merge is undone', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { sources, target, caller } = await createLikedProposals(testData);
    const [source] = sources;

    await caller.decision.mergeProposals({
      sourceProposalId: source!.id,
      targetProposalId: target.id,
    });
    await caller.decision.unmergeProposal({ sourceProposalId: source!.id });

    const [unmergedTarget, unmergedSource] = await Promise.all([
      caller.decision.getProposal({ profileId: target.profileId }),
      caller.decision.getProposal({ profileId: source!.profileId }),
    ]);
    expect(unmergedTarget.likesCount).toBe(1);
    expect(unmergedSource.likesCount).toBe(1);
  });

  it('carries the likes into the pipeline metrics the results are built from', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { sources, target, caller } = await createLikedProposals(testData);
    const [source] = sources;

    await caller.decision.mergeProposals({
      sourceProposalId: source!.id,
      targetProposalId: target.id,
    });

    // The pipeline only ever sees the target, so the likes must arrive with it.
    const [targetRow] = await db
      .select()
      .from(proposals)
      .where(eq(proposals.id, target.id));
    const metrics = await aggregateProposalMetrics([targetRow!]);

    expect(metrics[target.id]?.likesCount).toBe(2);
  });

  it("reports every proposal a merged-away proposal's likes land on, so each page refreshes", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { sources, target, setup, caller } = await createLikedProposals(
      testData,
      { sourceCount: 2 },
    );
    const [first, second] = sources;
    const { session } = await createIsolatedSession(setup.userEmail);

    const engagementTarget = () =>
      assertProposalEngagementAccess({
        user: session.user,
        profileId: first!.profileId,
      });

    expect(await engagementTarget()).toMatchObject({
      proposalId: first!.id,
      mergeTargetIds: [],
    });

    await caller.decision.mergeProposals({
      sourceProposalId: first!.id,
      targetProposalId: second!.id,
    });
    await caller.decision.mergeProposals({
      sourceProposalId: second!.id,
      targetProposalId: target.id,
    });

    const { proposalId, mergeTargetIds } = await engagementTarget();
    expect(proposalId).toBe(first!.id);
    expect([...mergeTargetIds].sort()).toEqual([second!.id, target.id].sort());
  });

  it('drops the likes of a deleted proposal rather than carrying them over', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { sources, target, caller } = await createLikedProposals(testData);
    const [source] = sources;

    await caller.decision.mergeProposals({
      sourceProposalId: source!.id,
      targetProposalId: target.id,
    });
    await db
      .update(proposals)
      .set({ deletedAt: new Date().toISOString() })
      .where(eq(proposals.id, source!.id));

    const afterDelete = await caller.decision.getProposal({
      profileId: target.profileId,
    });
    expect(afterDelete.likesCount).toBe(1);
  });
});
