import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProposalRelationshipType,
  ProposalStatus,
  Visibility,
  proposalRelationships,
  proposals,
} from '@op/db/schema';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating/decision';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

const UNKNOWN_PROPOSAL_ID = '00000000-0000-0000-0000-000000000000';

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

/**
 * Two proposals in one instance, both carrying a legacy `description` so the
 * preview resolves without a collaboration-server round trip.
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
      proposalData: {
        title: 'Community Garden Expansion',
        description: 'Our community faces challenges with food security.',
      },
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

describe.concurrent('listContributingProposals', () => {
  it('returns a card for each proposal merged into this one', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, target, caller } = await createMergeableProposals(testData);

    // Categories come from the stored snapshot, which `createProposal` seeds
    // with a title and description only.
    await db
      .update(proposals)
      .set({
        proposalData: {
          title: 'Community Garden Expansion',
          description: 'Our community faces challenges with food security.',
          category: ['Council District 5'],
        },
      })
      .where(eq(proposals.id, source.id));

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    const result = await caller.decision.listContributingProposals({
      proposalId: target.id,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      id: source.id,
      // The proposal route is keyed on the profile, not the id.
      profileId: source.profileId,
      proposalData: {
        title: 'Community Garden Expansion',
        category: ['Council District 5'],
      },
      previewText: 'Our community faces challenges with food security.',
      // `isAnonymous` present means the `profileUsers` join was selected;
      // without it every author reads as non-anonymous.
      submittedBy: { name: expect.any(String), isAnonymous: false },
    });
  });

  it('leaves the categories empty when the proposal carries none', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, target, caller } = await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    const result = await caller.decision.listContributingProposals({
      proposalId: target.id,
    });

    // An empty array, not undefined — the card renders no meta separator.
    expect(result.items[0]?.proposalData.category).toEqual([]);
  });

  it('reads one direction only: the merged-away proposal has no contributors', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, target, caller } = await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    // The other direction is the header's "Merged into …" notice.
    const result = await caller.decision.listContributingProposals({
      proposalId: source.id,
    });

    expect(result.items).toEqual([]);
  });

  it('is empty for a proposal nothing was merged into', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { target, caller } = await createMergeableProposals(testData);

    const result = await caller.decision.listContributingProposals({
      proposalId: target.id,
    });

    expect(result.items).toEqual([]);
  });

  it('drops the card once unmerged', async ({ task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { source, target, caller } = await createMergeableProposals(testData);

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });
    await caller.decision.unmergeProposal({ sourceProposalId: source.id });

    const result = await caller.decision.listContributingProposals({
      proposalId: target.id,
    });

    expect(result.items).toEqual([]);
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

    // A merged-away proposal is hidden from listings, not from this section.
    const result = await memberCaller.decision.listContributingProposals({
      proposalId: target.id,
    });

    expect(result.items.map((proposal) => proposal.id)).toEqual([source.id]);
  });

  it('serves a public visitor the visible contributing ideas only', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, source, target, caller } =
      await createMergeableProposals(testData);

    const hidden = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Hidden Idea', description: 'Also merged away' },
      status: ProposalStatus.SHORTLISTED,
    });

    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });
    await caller.decision.mergeProposals({
      sourceProposalId: hidden.id,
      targetProposalId: target.id,
    });

    await db
      .update(proposals)
      .set({ visibility: Visibility.HIDDEN })
      .where(eq(proposals.id, hidden.id));

    await testData.makeDecisionPublic(setup.instance.profileId);

    // A no-JWT caller resolves to GLOBAL_USER_PUBLIC, which holds no grant on
    // any proposal's own profile — so the exceptions can never admit one.
    const publicCaller = createCaller(await createTestContextWithSession(null));
    const result = await publicCaller.decision.listContributingProposals({
      proposalId: target.id,
    });

    expect(result.items.map((proposal) => proposal.id)).toEqual([source.id]);
  });

  it('loads on a proposal only an admin can open', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, source, caller } =
      await createMergeableProposals(testData);

    // Authored by a member, so the admin's access is the instance-admin
    // exception rather than proposal-level access.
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

    const result = await caller.decision.listContributingProposals({
      proposalId: target.id,
    });

    expect(result.items.map((proposal) => proposal.id)).toEqual([source.id]);
  });

  it('shows a hidden contributing proposal to an admin but not to other members', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, target, caller } =
      await createMergeableProposals(testData);

    // Authored by one member and read by another, so neither reaches it
    // through proposal-level access.
    const [submitter, member] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [setup.instance.profileId],
      }),
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [setup.instance.profileId],
      }),
    ]);
    const source = await testData.createProposal({
      userEmail: submitter.email,
      processInstanceId: instanceId,
      proposalData: { title: 'Member Idea', description: 'Merges away' },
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

    const memberCaller = await createAuthenticatedCaller(member.email);

    const [adminResult, memberResult] = await Promise.all([
      caller.decision.listContributingProposals({ proposalId: target.id }),
      memberCaller.decision.listContributingProposals({
        proposalId: target.id,
      }),
    ]);

    expect(adminResult.items.map((proposal) => proposal.id)).toEqual([
      source.id,
    ]);
    expect(memberResult.items).toEqual([]);
  });
});

async function insertDevelopedEdge({
  instanceId,
  sourceProposalId,
  targetProposalId,
  createdAt = new Date(),
  deletedAt,
}: {
  instanceId: string;
  sourceProposalId: string;
  targetProposalId: string;
  createdAt?: Date;
  deletedAt?: Date;
}) {
  await db.insert(proposalRelationships).values({
    processInstanceId: instanceId,
    sourceProposalId,
    targetProposalId,
    relationshipType: ProposalRelationshipType.DEVELOPED,
    createdAt: createdAt.toISOString(),
    deletedAt: deletedAt?.toISOString(),
  });
}

describe.concurrent('listContributingProposals for a developed proposal', () => {
  it('lists the proposals it was developed from', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, source, target, caller } =
      await createMergeableProposals(testData);

    await insertDevelopedEdge({
      instanceId,
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    const result = await caller.decision.listContributingProposals({
      proposalId: target.id,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      id: source.id,
      relationshipType: ProposalRelationshipType.DEVELOPED,
      previewText: 'Our community faces challenges with food security.',
    });
  });

  it('lists merged and developed sources together in edge order', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, source, target, caller } =
      await createMergeableProposals(testData);
    const mergedSource = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Merged Idea', description: 'Merges in' },
      status: ProposalStatus.SHORTLISTED,
    });

    // Older than the merge below, so it comes first.
    await insertDevelopedEdge({
      instanceId,
      sourceProposalId: source.id,
      targetProposalId: target.id,
      createdAt: new Date(Date.now() - 60 * 60 * 1000),
    });
    await caller.decision.mergeProposals({
      sourceProposalId: mergedSource.id,
      targetProposalId: target.id,
    });

    const result = await caller.decision.listContributingProposals({
      proposalId: target.id,
    });

    expect(
      result.items.map(({ id, relationshipType }) => ({
        id,
        relationshipType,
      })),
    ).toEqual([
      { id: source.id, relationshipType: ProposalRelationshipType.DEVELOPED },
      {
        id: mergedSource.id,
        relationshipType: ProposalRelationshipType.MERGED,
      },
    ]);
  });

  it('lists a source with both a developed and a merged edge once, as developed', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, source, target, caller } =
      await createMergeableProposals(testData);

    await insertDevelopedEdge({
      instanceId,
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });
    await caller.decision.mergeProposals({
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    const result = await caller.decision.listContributingProposals({
      proposalId: target.id,
    });

    expect(
      result.items.map(({ id, relationshipType }) => ({
        id,
        relationshipType,
      })),
    ).toEqual([
      { id: source.id, relationshipType: ProposalRelationshipType.DEVELOPED },
    ]);
  });

  it('does not list ideas merged into a source', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, source, target, caller } =
      await createMergeableProposals(testData);
    const ideaMergedIntoSource = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Earlier Idea', description: 'Merges away' },
      status: ProposalStatus.SHORTLISTED,
    });

    await caller.decision.mergeProposals({
      sourceProposalId: ideaMergedIntoSource.id,
      targetProposalId: source.id,
    });
    await insertDevelopedEdge({
      instanceId,
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });

    const result = await caller.decision.listContributingProposals({
      proposalId: target.id,
    });

    expect(result.items.map((proposal) => proposal.id)).toEqual([source.id]);
  });

  it('does not list a source whose developed edge was deleted', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, source, target, caller } =
      await createMergeableProposals(testData);

    await insertDevelopedEdge({
      instanceId,
      sourceProposalId: source.id,
      targetProposalId: target.id,
      deletedAt: new Date(),
    });

    const result = await caller.decision.listContributingProposals({
      proposalId: target.id,
    });

    expect(result.items).toEqual([]);
  });

  it('omits a source the caller cannot read', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, source, target } =
      await createMergeableProposals(testData);
    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });

    await insertDevelopedEdge({
      instanceId,
      sourceProposalId: source.id,
      targetProposalId: target.id,
    });
    await db
      .update(proposals)
      .set({ visibility: Visibility.HIDDEN })
      .where(eq(proposals.id, source.id));

    const memberCaller = await createAuthenticatedCaller(member.email);
    const result = await memberCaller.decision.listContributingProposals({
      proposalId: target.id,
    });

    expect(result.items).toEqual([]);
  });
});

describeDecisionAccessTierGating('decision.listContributingProposals', {
  noJwtNonPublic: accessTierGatingCell(
    'admits no-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectPassesAccessTierGate(
        caller.decision.listContributingProposals({
          proposalId: UNKNOWN_PROPOSAL_ID,
        }),
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'admits anon-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectPassesAccessTierGate(
        caller.decision.listContributingProposals({
          proposalId: UNKNOWN_PROPOSAL_ID,
        }),
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'admits out-of-network user-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectPassesAccessTierGate(
        caller.decision.listContributingProposals({
          proposalId: UNKNOWN_PROPOSAL_ID,
        }),
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.decision.listContributingProposals({
          proposalId: UNKNOWN_PROPOSAL_ID,
        }),
      );
    },
  ),
});
