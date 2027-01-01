import { mockCollab } from '@op/collab/testing';
import {
  affirmVoterAttestation,
  parseProposalData,
  resolveVoterAddress,
} from '@op/common';
import type { BudgetData, VoterEnrolmentRule } from '@op/common/client';
import {
  TEST_PERMISSION_BITS,
  TestDecisionsDataManager,
  completeDecisionDuring,
} from '@op/common/testing';
import {
  createDecisionBoundary,
  ensureProposalCategoryTerms,
} from '@op/common/testing/data';
import {
  ModerationFlagStatus,
  ModerationItemType,
  ModerationSource,
  ProcessStatus,
  ProposalStatus,
  Visibility,
  decisionTransitionProposals,
  moderationFlags,
  processInstances,
  proposalHistory,
  proposals as proposalsTable,
  stateTransitionHistory,
  taxonomyTerms,
} from '@op/db/schema';
import { db, desc, eq, inArray } from '@op/db/test';
import type { AmountUnit } from '@op/types/amountUnit';
import { describe, expect, it } from 'vitest';

import { appRouter } from '..';
import { createGatingCallers } from '../../test/helpers/gating/callers';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating/decision';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

const USD: AmountUnit = { kind: 'currency', code: 'USD' };
const DOTS: AmountUnit = { kind: 'custom', label: 'dots' };

type PricedField = 'budget' | 'cost';

interface VotingSchemaOptions {
  maxVotesPerMember?: number;
  voterBudget?: number;
  voterCostField?: PricedField;
  /** Priced fields on the template; omit to leave it unpriced. */
  pricedFields?: PricedField[];
  ranked?: boolean;
  enrolment?: VoterEnrolmentRule;
}

const pricedFieldSchemas = {
  budget: {
    type: 'object',
    title: 'Budget',
    'x-format': 'money',
    properties: {
      amount: { type: 'number' },
      currency: { type: 'string', default: 'USD' },
    },
  },
  cost: { type: 'number', title: 'Cost', 'x-unit': DOTS },
} satisfies Record<PricedField, unknown>;

function buildProposalFormSchema(pricedFields: PricedField[]) {
  return {
    type: 'object',
    properties: {
      title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
      ...Object.fromEntries(
        pricedFields.map((field) => [field, pricedFieldSchemas[field]]),
      ),
    },
    required: ['title'],
  };
}

/**
 * Voting schema with three phases: submission, voting, results.
 * `maxVotesPerMember` can be overridden per test by caller-side edits to the returned object.
 */
function buildVotingSchema({
  maxVotesPerMember,
  voterBudget,
  voterCostField,
  pricedFields,
  ranked,
  enrolment,
}: VotingSchemaOptions = {}) {
  return {
    id: 'voting-test',
    version: '1.0.0',
    name: 'Voting Test Schema',
    description: 'Schema for voting integration tests',
    ...(pricedFields && {
      proposalTemplate: buildProposalFormSchema(pricedFields),
    }),
    phases: [
      {
        id: 'submission',
        name: 'Submission',
        rules: {
          proposals: { submit: true },
          voting: { submit: false },
          advancement: { method: 'manual' as const },
        },
      },
      {
        id: 'voting',
        name: 'Voting',
        rules: {
          proposals: { submit: false },
          voting: {
            submit: true,
            ...(maxVotesPerMember !== undefined && { maxVotesPerMember }),
            ...(voterBudget !== undefined && { voterBudget }),
            ...(voterCostField !== undefined && { voterCostField }),
            ...(ranked !== undefined && { ranked }),
            ...(enrolment !== undefined && { enrolment }),
          },
          advancement: { method: 'manual' as const },
        },
      },
      {
        id: 'results',
        name: 'Results',
        rules: {
          proposals: { submit: false },
          voting: { submit: false },
          advancement: { method: 'manual' as const },
        },
      },
    ],
  };
}

async function setupVotingInstance(
  testData: TestDecisionsDataManager,
  opts: VotingSchemaOptions & {
    proposalCount: number;
    votingEnabled?: boolean;
    /** Per-proposal priced values; `budget` is money, `cost` a dot count. */
    proposalPrices?: Array<{ budget?: BudgetData; cost?: number } | undefined>;
    /** Per-proposal pin, so the boundary tags the proposal with its category. */
    proposalLocations?: Array<{ lat: number; lng: number } | undefined>;
    /** Runs after the decision exists and before its proposals, e.g. to import boundaries. */
    beforeProposals?: (setup: {
      instance: { instance: { id: string; profileId: string | null } };
    }) => Promise<void>;
  },
) {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    processSchema: buildVotingSchema(opts),
  });

  const instance = setup.instance;
  await opts.beforeProposals?.(setup);

  const proposals = await Promise.all(
    Array.from({ length: opts.proposalCount }, (_, i) =>
      testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instance.instance.id,
        proposalData: {
          title: `Proposal ${i + 1}`,
          ...opts.proposalPrices?.[i],
          ...(opts.proposalLocations?.[i]
            ? { location: opts.proposalLocations[i] }
            : {}),
        },
        status: ProposalStatus.SUBMITTED,
      }),
    ),
  );

  // Voting prices from the live document, so it must match the snapshot.
  proposals.forEach((proposal, i) => {
    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId?: string;
    };
    const prices = opts.proposalPrices?.[i];

    if (collaborationDocId) {
      mockCollab.setDocFragments(collaborationDocId, {
        title: `Proposal ${i + 1}`,
        ...(prices?.budget && { budget: JSON.stringify(prices.budget) }),
        ...(prices?.cost !== undefined && { cost: String(prices.cost) }),
      });
    }
  });

  const targetPhase = opts.votingEnabled === false ? 'submission' : 'voting';
  await db
    .update(processInstances)
    .set({ currentStateId: targetPhase })
    .where(eq(processInstances.id, instance.instance.id));

  return { setup, instance, proposals };
}

describe.concurrent('submitVote', () => {
  it('rejects selection exceeding phase maxVotesPerMember', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      maxVotesPerMember: 2,
      proposalCount: 3,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: proposals.map((p) => p.id),
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('accepts selection at the phase maxVotesPerMember cap', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      maxVotesPerMember: 2,
      proposalCount: 3,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: proposals.slice(0, 2).map((p) => p.id),
    });

    expect(result.selectedProposalIds).toHaveLength(2);
  });

  it('treats undefined maxVotesPerMember as unlimited', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      maxVotesPerMember: undefined,
      proposalCount: 5,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: proposals.map((p) => p.id),
    });

    expect(result.selectedProposalIds).toHaveLength(5);
  });

  it('rejects voting when phase disallows voting', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 2,
      votingEnabled: false,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('rejects a ballot once the decision is completed or cancelled', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 1,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const castBallot = () =>
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id],
      });
    const setStatus = (status: ProcessStatus) =>
      db
        .update(processInstances)
        .set({ status })
        .where(eq(processInstances.id, instance.instance.id));

    await setStatus(ProcessStatus.COMPLETED);
    await expect(castBallot()).rejects.toMatchObject({
      cause: { name: 'ValidationError' },
    });

    await setStatus(ProcessStatus.CANCELLED);
    await expect(castBallot()).rejects.toMatchObject({
      cause: { name: 'ValidationError' },
    });
  });

  it('rejects a ballot when the decision completes while the ballot waits on it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 1,
    });
    const instanceId = instance.instance.id;
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await completeDecisionDuring({
      instanceId,
      write: () =>
        caller.decision.submitVote({
          processInstanceId: instanceId,
          selectedProposalIds: [proposals[0]!.id],
        }),
    });

    expect(result).toMatchObject({
      status: 'rejected',
      reason: { cause: { name: 'ValidationError' } },
    });
    await expect(
      db.query.decisionsVoteSubmissions.findMany({
        where: { processInstanceId: instanceId },
        columns: { id: true },
      }),
    ).resolves.toEqual([]);
  });
});

async function attachToVotingPhase(instanceId: string, proposalIds: string[]) {
  const [transition] = await db
    .insert(stateTransitionHistory)
    .values({
      processInstanceId: instanceId,
      fromStateId: 'submission',
      toStateId: 'voting',
      selectionConfirmedAt: new Date(),
    })
    .returning();

  if (!transition) {
    throw new Error('Transition was not created');
  }

  for (const proposalId of proposalIds) {
    const [history] = await db
      .select({ historyId: proposalHistory.historyId })
      .from(proposalHistory)
      .where(eq(proposalHistory.id, proposalId))
      .orderBy(desc(proposalHistory.historyCreatedAt))
      .limit(1);

    if (!history) {
      throw new Error(`No history row for proposal ${proposalId}`);
    }

    await db.insert(decisionTransitionProposals).values({
      processInstanceId: instanceId,
      transitionHistoryId: transition.id,
      proposalId,
      proposalHistoryId: history.historyId,
    });
  }

  return transition;
}

describe.concurrent('submitVote ballot scope', () => {
  it('rejects a vote for a proposal that did not advance to the voting phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 2,
    });
    await attachToVotingPhase(instance.instance.id, [proposals[0]!.id]);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[1]!.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { processInstanceId: instance.instance.id },
      }),
    ).resolves.toBeUndefined();
  });

  it('rejects a vote for a hidden proposal in the voting phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 1,
    });
    await attachToVotingPhase(instance.instance.id, [proposals[0]!.id]);
    await db
      .update(proposalsTable)
      .set({ visibility: Visibility.HIDDEN })
      .where(eq(proposalsTable.id, proposals[0]!.id));

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { processInstanceId: instance.instance.id },
      }),
    ).resolves.toBeUndefined();
  });

  it('rejects a vote for a proposal with an active moderation flag', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 1,
    });
    await attachToVotingPhase(instance.instance.id, [proposals[0]!.id]);
    onTestFinished(async () => {
      await db
        .delete(moderationFlags)
        .where(eq(moderationFlags.itemId, proposals[0]!.id));
    });
    await db.insert(moderationFlags).values({
      itemType: ModerationItemType.PROPOSAL,
      itemId: proposals[0]!.id,
      status: ModerationFlagStatus.FLAGGED,
      source: ModerationSource.AUTOMATED,
      reason: 'integration-test verdict',
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { processInstanceId: instance.instance.id },
      }),
    ).resolves.toBeUndefined();
  });

  it('accepts a vote for a proposal that advanced to the voting phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 2,
    });
    await attachToVotingPhase(instance.instance.id, [proposals[0]!.id]);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: [proposals[0]!.id],
    });

    expect(result.selectedProposalIds).toEqual([proposals[0]!.id]);
  });

  it('accepts a vote for a proposal submitted after the voting phase began', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 2,
    });
    const transition = await attachToVotingPhase(instance.instance.id, [
      proposals[0]!.id,
    ]);
    const lateProposal = proposals[1]!;
    await db
      .update(proposalsTable)
      .set({
        createdAt: new Date(
          transition.transitionedAt.getTime() + 1000,
        ).toISOString(),
      })
      .where(eq(proposalsTable.id, lateProposal.id));

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: [lateProposal.id],
    });

    expect(result.selectedProposalIds).toEqual([lateProposal.id]);
  });
});

describe.concurrent('submitVote knapsack budget', () => {
  async function getVoteData(voteSubmissionId: string) {
    const row = await db.query.decisionsVoteSubmissions.findFirst({
      where: { id: voteSubmissionId },
    });

    return row?.voteData;
  }

  it('accepts a ballot under the voter budget and snapshots what it enforced', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      voterBudget: 1000,
      pricedFields: ['budget'],
      proposalCount: 2,
      proposalPrices: [
        { budget: { amount: 300, currency: 'USD' } },
        { budget: { amount: 450, currency: 'USD' } },
      ],
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: proposals.map((p) => p.id),
    });

    expect(await getVoteData(result.id)).toMatchObject({
      voterBudget: 1000,
      voterCostField: 'budget',
      costUnit: USD,
      totalCost: 750,
      selections: [
        { proposalId: proposals[0]!.id, cost: 300 },
        { proposalId: proposals[1]!.id, cost: 450 },
      ],
    });
  });

  it('rejects a ballot over the voter budget and writes no submission', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      voterBudget: 700,
      pricedFields: ['budget'],
      proposalCount: 2,
      proposalPrices: [
        { budget: { amount: 300, currency: 'USD' } },
        { budget: { amount: 450, currency: 'USD' } },
      ],
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: proposals.map((p) => p.id),
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    const submissions = await db.query.decisionsVoteSubmissions.findMany({
      where: { processInstanceId: instance.instance.id },
    });

    expect(submissions).toHaveLength(0);
  });

  it('charges nothing for a proposal with no budget', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      voterBudget: 300,
      pricedFields: ['budget'],
      proposalCount: 2,
      proposalPrices: [{ budget: { amount: 300, currency: 'USD' } }],
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: proposals.map((p) => p.id),
    });

    expect(await getVoteData(result.id)).toMatchObject({
      totalCost: 300,
      selections: [
        { proposalId: proposals[0]!.id, cost: 300 },
        { proposalId: proposals[1]!.id, cost: null },
      ],
    });
  });

  it('charges nothing for a budget stored in another currency', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      voterBudget: 300,
      pricedFields: ['budget'],
      proposalCount: 2,
      proposalPrices: [
        { budget: { amount: 300, currency: 'USD' } },
        { budget: { amount: 9000, currency: 'EUR' } },
      ],
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: proposals.map((p) => p.id),
    });

    expect(await getVoteData(result.id)).toMatchObject({ totalCost: 300 });
  });

  it('charges from the cost field the rules name', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      voterBudget: 10,
      voterCostField: 'cost',
      pricedFields: ['cost'],
      proposalCount: 2,
      proposalPrices: [{ cost: 7 }, { cost: 5 }],
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: proposals.map((p) => p.id),
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: [proposals[0]!.id],
    });

    expect(await getVoteData(result.id)).toMatchObject({
      voterCostField: 'cost',
      costUnit: DOTS,
      totalCost: 7,
    });
  });

  it('leaves the money budget out of a dot-costed ballot', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      voterBudget: 3,
      voterCostField: 'cost',
      pricedFields: ['budget', 'cost'],
      proposalCount: 3,
      proposalPrices: [
        { budget: { amount: 900, currency: 'USD' }, cost: 1 },
        { budget: { amount: 900, currency: 'USD' }, cost: 1 },
        { budget: { amount: 900, currency: 'USD' }, cost: 1 },
      ],
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: proposals.map((p) => p.id),
    });

    expect(await getVoteData(result.id)).toMatchObject({
      voterCostField: 'cost',
      costUnit: DOTS,
      totalCost: 3,
    });
  });

  it('rejects every ballot when the rules name a field the template does not price', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      voterBudget: 10,
      voterCostField: 'cost',
      pricedFields: ['budget'],
      proposalCount: 1,
      proposalPrices: [{ budget: { amount: 1, currency: 'USD' } }],
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('applies the count cap and the budget cap independently', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      maxVotesPerMember: 2,
      voterBudget: 800,
      pricedFields: ['budget'],
      proposalCount: 3,
      proposalPrices: [
        { budget: { amount: 300, currency: 'USD' } },
        { budget: { amount: 450, currency: 'USD' } },
        { budget: { amount: 900, currency: 'USD' } },
      ],
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Within budget, over the count cap.
    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: proposals.map((p) => p.id),
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    // Within the count cap, over budget.
    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id, proposals[2]!.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: [proposals[0]!.id, proposals[1]!.id],
    });

    expect(result.selectedProposalIds).toHaveLength(2);
  });

  it('charges the document fragment’s budget, not the stale snapshot', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      voterBudget: 500,
      pricedFields: ['budget'],
      proposalCount: 1,
      proposalPrices: [{ budget: { amount: 100, currency: 'USD' } }],
    });

    const proposal = proposals[0]!;
    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId?: string;
    };

    mockCollab.setDocFragments(collaborationDocId!, {
      title: 'Proposal 1',
      budget: JSON.stringify({ amount: 900, currency: 'USD' }),
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposal.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('leaves the budget keys off a submission with no cap', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      pricedFields: ['budget'],
      proposalCount: 1,
      proposalPrices: [{ budget: { amount: 300, currency: 'USD' } }],
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: [proposals[0]!.id],
    });

    const voteData = await getVoteData(result.id);

    expect(voteData?.voterBudget).toBeUndefined();
    expect(voteData?.voterCostField).toBeUndefined();
    expect(voteData?.costUnit).toBeUndefined();
    expect(voteData?.totalCost).toBeUndefined();
    expect(voteData?.selections).toEqual([
      { proposalId: proposals[0]!.id, cost: null },
    ]);
  });
});

/** A form row whose `cost` is money in USD, unlike the instance template's dots. */
const usdCostForm = {
  type: 'object',
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    cost: { ...pricedFieldSchemas.budget, title: 'Cost' },
  },
  required: ['title'],
};

/** Writes `proposal` under a new form row and seeds its live `cost` fragment. */
async function writeUnderForm({
  testData,
  instanceId,
  proposal,
  schema,
  costFragment,
}: {
  testData: TestDecisionsDataManager;
  instanceId: string;
  proposal: { id: string; proposalData: unknown };
  schema: Record<string, unknown>;
  costFragment: string;
}) {
  const form = await testData.createFormSchema({
    processInstanceId: instanceId,
    name: 'Entry',
    schema,
  });
  await db
    .update(proposalsTable)
    .set({ formSchemaId: form.id })
    .where(eq(proposalsTable.id, proposal.id));
  const { collaborationDocId } = parseProposalData(proposal.proposalData);
  if (!collaborationDocId) {
    throw new Error(`Proposal ${proposal.id} has no collaboration document`);
  }
  mockCollab.setDocFragments(collaborationDocId, {
    title: 'Entry',
    cost: costFragment,
  });
  return form;
}

describe.concurrent('submitVote with proposals under their own forms', () => {
  it('rejects a ballot with a proposal whose form prices the cost in another unit than the budget', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      voterBudget: 10,
      voterCostField: 'cost',
      pricedFields: ['cost'],
      proposalCount: 1,
    });
    await writeUnderForm({
      testData,
      instanceId: instance.instance.id,
      proposal: proposals[0]!,
      schema: usdCostForm,
      costFragment: JSON.stringify({ amount: 3, currency: 'USD' }),
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'BallotCostError' } });
  });

  it('accepts a ballot within the voter budget and rejects one over it when each proposal is priced under its own USD form, the submission phase names that form, and the instance template prices the cost in dots', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      voterBudget: 700,
      voterCostField: 'cost',
      pricedFields: ['cost'],
      proposalCount: 3,
    });
    const instanceId = instance.instance.id;
    const amounts = [300, 400, 450];
    const forms = await Promise.all(
      proposals.map((proposal, i) =>
        writeUnderForm({
          testData,
          instanceId,
          proposal,
          schema: usdCostForm,
          costFragment: JSON.stringify({ amount: amounts[i], currency: 'USD' }),
        }),
      ),
    );
    await testData.setPhaseFormSchemaId({
      instanceId,
      phaseId: 'submission',
      formSchemaId: forms[0]!.id,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instanceId,
        selectedProposalIds: [proposals[1]!.id, proposals[2]!.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    const result = await caller.decision.submitVote({
      processInstanceId: instanceId,
      selectedProposalIds: [proposals[0]!.id, proposals[1]!.id],
    });
    const submission = await db.query.decisionsVoteSubmissions.findFirst({
      where: { id: result.id },
    });

    expect(submission?.voteData).toMatchObject({
      voterBudget: 700,
      voterCostField: 'cost',
      costUnit: USD,
      totalCost: 700,
      selections: [
        { proposalId: proposals[0]!.id, cost: 300 },
        { proposalId: proposals[1]!.id, cost: 400 },
      ],
    });
  });
});

describe.concurrent('getVotingStatus budget unit', () => {
  it('takes the cap unit from the instance template when no phase names a form, from the form an earlier phase names, and from the form of the voting phase over an earlier one', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await setupVotingInstance(testData, {
      voterBudget: 10,
      voterCostField: 'cost',
      pricedFields: ['cost'],
      proposalCount: 0,
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);
    const readCostUnit = async () =>
      (
        await caller.decision.getVotingStatus({
          processInstanceId: instance.instance.id,
        })
      ).votingConfiguration.costUnit;

    expect(await readCostUnit()).toEqual(DOTS);

    const usdForm = await testData.createFormSchema({
      processInstanceId: instance.instance.id,
      name: 'Entry',
      schema: usdCostForm,
    });
    await testData.setPhaseFormSchemaId({
      instanceId: instance.instance.id,
      phaseId: 'submission',
      formSchemaId: usdForm.id,
    });

    expect(await readCostUnit()).toEqual(USD);

    const dotsForm = await testData.createFormSchema({
      processInstanceId: instance.instance.id,
      name: 'Ballot',
      schema: buildProposalFormSchema(['cost']),
    });
    await testData.setPhaseFormSchemaId({
      instanceId: instance.instance.id,
      phaseId: 'voting',
      formSchemaId: dotsForm.id,
    });

    expect(await readCostUnit()).toEqual(DOTS);
  });
});

describe.concurrent('submitVote ranked ballots', () => {
  async function getSelections(voteSubmissionId: string) {
    return db.query.decisionsVoteProposals.findMany({
      where: { voteSubmissionId },
      orderBy: { rank: 'asc', createdAt: 'asc' },
    });
  }

  it('persists the submission order as a rank', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      ranked: true,
      proposalCount: 3,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const ballot = [proposals[2]!.id, proposals[0]!.id, proposals[1]!.id];

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: ballot,
    });

    expect(await getSelections(result.id)).toMatchObject([
      { proposalId: ballot[0], rank: 1 },
      { proposalId: ballot[1], rank: 2 },
      { proposalId: ballot[2], rank: 3 },
    ]);
  });

  it('reads a ranked ballot back in the order it was cast', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      ranked: true,
      proposalCount: 3,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const ballot = [proposals[2]!.id, proposals[0]!.id, proposals[1]!.id];

    await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: ballot,
    });

    const status = await caller.decision.getVotingStatus({
      processInstanceId: instance.instance.id,
    });

    expect(status.votingConfiguration.ranked).toBe(true);
    expect(status.selectedProposals?.map((p) => p.id)).toEqual(ballot);
  });

  it('keeps a ballot marked ranked after the phase moves on', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      ranked: true,
      proposalCount: 2,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const ballot = [proposals[1]!.id, proposals[0]!.id];

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: ballot,
    });
    expect(result.ranked).toBe(true);

    await db
      .update(processInstances)
      .set({ currentStateId: 'results' })
      .where(eq(processInstances.id, instance.instance.id));

    const status = await caller.decision.getVotingStatus({
      processInstanceId: instance.instance.id,
    });

    expect(status.votingConfiguration.ranked).toBe(false);
    expect(status.voteSubmission?.ranked).toBe(true);
    expect(status.voteSubmission?.selectedProposalIds).toEqual(ballot);
  });

  it('leaves rank null on an unranked phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 2,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: proposals.map((p) => p.id),
    });

    const selections = await getSelections(result.id);

    expect(selections).toHaveLength(2);
    expect(selections.every((s) => s.rank === null)).toBe(true);
    expect(result.ranked).toBe(false);

    const status = await caller.decision.getVotingStatus({
      processInstanceId: instance.instance.id,
    });
    expect(status.voteSubmission?.ranked).toBe(false);
  });

  it('records the rank alongside the cost in the ballot snapshot', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      ranked: true,
      voterBudget: 1000,
      pricedFields: ['budget'],
      proposalCount: 2,
      proposalPrices: [
        { budget: { amount: 300, currency: 'USD' } },
        { budget: { amount: 450, currency: 'USD' } },
      ],
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const ballot = [proposals[1]!.id, proposals[0]!.id];

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: ballot,
    });

    const row = await db.query.decisionsVoteSubmissions.findFirst({
      where: { id: result.id },
    });

    expect(row?.voteData.selections).toEqual([
      { proposalId: ballot[0], cost: 450, rank: 1 },
      { proposalId: ballot[1], cost: 300, rank: 2 },
    ]);
  });

  it('still rejects duplicate selections on a ranked ballot', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      ranked: true,
      proposalCount: 2,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id, proposals[0]!.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('writes nothing when a ranked ballot overruns the voter budget', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      ranked: true,
      voterBudget: 700,
      pricedFields: ['budget'],
      proposalCount: 2,
      proposalPrices: [
        { budget: { amount: 300, currency: 'USD' } },
        { budget: { amount: 450, currency: 'USD' } },
      ],
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: proposals.map((p) => p.id),
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    const submissions = await db.query.decisionsVoteSubmissions.findMany({
      where: { processInstanceId: instance.instance.id },
    });

    expect(submissions).toHaveLength(0);
  });
});

describe.concurrent('getVotingStatus', () => {
  it('reports the ballot read-only once the decision is completed', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await setupVotingInstance(testData, {
      proposalCount: 0,
    });
    await db
      .update(processInstances)
      .set({ status: ProcessStatus.COMPLETED })
      .where(eq(processInstances.id, instance.instance.id));

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const status = await caller.decision.getVotingStatus({
      processInstanceId: instance.instance.id,
    });

    expect(status.votingConfiguration.isReadOnly).toBe(true);
  });

  it('echoes the voter budget, its cost field and its unit', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await setupVotingInstance(testData, {
      voterBudget: 5000,
      voterCostField: 'cost',
      pricedFields: ['cost'],
      proposalCount: 0,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const status = await caller.decision.getVotingStatus({
      processInstanceId: instance.instance.id,
    });

    expect(status.votingConfiguration).toMatchObject({
      voterBudget: 5000,
      voterCostField: 'cost',
      costUnit: DOTS,
    });
  });

  it('reports no cost field when the phase sets no voter budget', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await setupVotingInstance(testData, {
      pricedFields: ['budget'],
      proposalCount: 0,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const status = await caller.decision.getVotingStatus({
      processInstanceId: instance.instance.id,
    });

    expect(status.votingConfiguration.voterBudget).toBeUndefined();
    expect(status.votingConfiguration.voterCostField).toBeUndefined();
    expect(status.votingConfiguration.costUnit).toBeUndefined();
  });

  it('returns undefined maxVotesPerMember when phase has no cap', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await setupVotingInstance(testData, {
      maxVotesPerMember: undefined,
      proposalCount: 0,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const status = await caller.decision.getVotingStatus({
      processInstanceId: instance.instance.id,
    });

    expect(status.votingConfiguration.maxVotesPerMember).toBeUndefined();
  });

  it('returns the phase cap when set', async ({ task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await setupVotingInstance(testData, {
      maxVotesPerMember: 3,
      proposalCount: 0,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const status = await caller.decision.getVotingStatus({
      processInstanceId: instance.instance.id,
    });

    expect(status.votingConfiguration.maxVotesPerMember).toBe(3);
  });
});

describeDecisionAccessTierGating('submitVote', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instance, proposals } = await setupVotingInstance(testData, {
        proposalCount: 1,
      });

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.submitVote({
          processInstanceId: instance.instance.id,
          selectedProposalIds: [proposals[0]!.id],
        }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'rejects anon-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instance, proposals } = await setupVotingInstance(testData, {
        proposalCount: 1,
      });

      const caller = await callers.anonJwt();

      await expectFailsAccessTierGate(
        caller.decision.submitVote({
          processInstanceId: instance.instance.id,
          selectedProposalIds: [proposals[0]!.id],
        }),
        'anon',
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'admits user-JWT caller past the tier gate, then the service refuses a non-member of a non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instance, proposals } = await setupVotingInstance(testData, {
        proposalCount: 1,
      });

      const caller = await callers.userJwt();
      const submitting = caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id],
      });

      await expectPassesAccessTierGate(submitting);
      await expect(submitting).rejects.toMatchObject({
        cause: { name: 'UnauthorizedError' },
      });
      await expect(
        db.query.decisionsVoteSubmissions.findFirst({
          where: { processInstanceId: instance.instance.id },
        }),
      ).resolves.toBeUndefined();
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { setup, instance, proposals } = await setupVotingInstance(
        testData,
        {
          proposalCount: 1,
        },
      );

      const caller = await callers.networkJwt(setup.userEmail);

      const result = await caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id],
      });

      expect(result.selectedProposalIds).toEqual([proposals[0]!.id]);
    },
  ),
});

describeDecisionAccessTierGating('getVotingStatus', {
  noJwtNonPublic: accessTierGatingCell(
    'admits no-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instance } = await setupVotingInstance(testData, {
        proposalCount: 0,
      });

      const caller = await callers.noJwt();

      await expectPassesAccessTierGate(
        caller.decision.getVotingStatus({
          processInstanceId: instance.instance.id,
        }),
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'admits anon-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instance } = await setupVotingInstance(testData, {
        proposalCount: 0,
      });

      const caller = await callers.anonJwt();

      await expectPassesAccessTierGate(
        caller.decision.getVotingStatus({
          processInstanceId: instance.instance.id,
        }),
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'admits user-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instance } = await setupVotingInstance(testData, {
        proposalCount: 0,
      });

      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(
        caller.decision.getVotingStatus({
          processInstanceId: instance.instance.id,
        }),
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { setup, instance } = await setupVotingInstance(testData, {
        proposalCount: 0,
      });

      const caller = await callers.networkJwt(setup.userEmail);

      const status = await caller.decision.getVotingStatus({
        processInstanceId: instance.instance.id,
      });

      expect(status.votingConfiguration).toBeDefined();
    },
  ),
});

describe.concurrent('submitVote with an enrolment rule', () => {
  const ATTESTATION = 'I affirm that I meet the eligibility requirements.';

  it('given the voting phase requires enrolment, when a member who has not enrolled votes, then the vote is refused as not enrolled and no submission is written', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 1,
      enrolment: { attestation: ATTESTATION },
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: proposals.map((p) => p.id),
      }),
    ).rejects.toMatchObject({ cause: { name: 'VoterNotEnrolledError' } });

    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { processInstanceId: instance.instance.id },
      }),
    ).resolves.toBeUndefined();
  });

  it('given a member enrolled before an admin rewrites the attestation, when they vote, then the vote is accepted because enrolment records only the time', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 1,
      enrolment: { attestation: ATTESTATION },
    });
    const key = {
      processInstanceId: instance.instance.id,
      authUserId: setup.user.id,
    };
    await resolveVoterAddress({
      ...key,
      address: 'anywhere',
      geocode: async () => [{ lat: 40.5, lng: -73.5 }],
    });
    await affirmVoterAttestation(key);
    const caller = await createAuthenticatedCaller(setup.userEmail);
    await caller.decision.updateDecisionInstance({
      instanceId: instance.instance.id,
      phases: [
        {
          phaseId: 'voting',
          rules: {
            voting: {
              submit: true,
              enrolment: {
                attestation: `I affirm the rewritten requirements ${task.id}.`,
              },
            },
          },
        },
      ],
    });

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: proposals.map((p) => p.id),
    });

    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { id: result.id },
        columns: { id: true },
      }),
    ).resolves.toEqual({ id: result.id });
  });

  it('given the voting phase requires enrolment, when an enrolled member votes, then the submission is written', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 1,
      enrolment: { attestation: ATTESTATION },
    });
    const key = {
      processInstanceId: instance.instance.id,
      authUserId: setup.user.id,
    };
    await resolveVoterAddress({
      ...key,
      address: 'anywhere',
      geocode: async () => [{ lat: 40.5, lng: -73.5 }],
    });
    await affirmVoterAttestation(key);
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: proposals.map((p) => p.id),
    });

    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { id: result.id },
        columns: { id: true, processInstanceId: true },
      }),
    ).resolves.toEqual({
      id: result.id,
      processInstanceId: instance.instance.id,
    });
  });
});

describe.concurrent('submitVote after the rule starts requiring a category', () => {
  const ATTESTATION = 'I affirm that I live in the city.';

  it('given a member enrolled with no category, when the rule now places voters by boundary and they vote, then the vote is refused and their enrolment reopens', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const area = `Area 7 ${task.id}`;
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 1,
      enrolment: { attestation: ATTESTATION },
      beforeProposals: async (created) => {
        const [term] = await ensureProposalCategoryTerms([area]);
        onTestFinished(async () => {
          await db
            .delete(taxonomyTerms)
            .where(inArray(taxonomyTerms.id, [term!.taxonomyTermId]));
        });
        await createDecisionBoundary({
          profileId: created.instance.instance.profileId!,
          name: area,
          taxonomyTermId: term!.taxonomyTermId,
        });
      },
    });
    const key = {
      processInstanceId: instance.instance.id,
      authUserId: setup.user.id,
    };
    await affirmVoterAttestation(key);
    const caller = await createAuthenticatedCaller(setup.userEmail);
    await caller.decision.updateDecisionInstance({
      instanceId: instance.instance.id,
      phases: [
        {
          phaseId: 'voting',
          rules: {
            voting: {
              submit: true,
              enrolment: { attestation: ATTESTATION, boundary: true },
            },
          },
        },
      ],
    });

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: proposals.map((p) => p.id),
      }),
    ).rejects.toMatchObject({ cause: { name: 'VoterNotEnrolledError' } });

    const row = await db.query.decisionVoterEnrolments.findFirst({
      where: { processInstanceId: instance.instance.id },
      columns: { enrolledAt: true, taxonomyTermId: true },
    });
    expect(row).toEqual({ enrolledAt: null, taxonomyTermId: null });
    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { processInstanceId: instance.instance.id },
      }),
    ).resolves.toBeUndefined();
  });
});

describe.concurrent("submitVote scoped to the voter's category", () => {
  const ATTESTATION = 'I affirm that I live in the city.';

  const enrolInAreaFive = async (
    testData: TestDecisionsDataManager,
    label: string,
    onTestFinished: (fn: () => Promise<void>) => void,
  ) => {
    const five = `Area 5 ${label}`;
    const { setup, instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 2,
      enrolment: { attestation: ATTESTATION, boundary: true },
      proposalLocations: [
        { lat: 40.5, lng: -73.5 },
        { lat: 10.5, lng: 10.5 },
      ],
      beforeProposals: async (created) => {
        const [termFive] = await ensureProposalCategoryTerms([five]);
        onTestFinished(async () => {
          await db
            .delete(taxonomyTerms)
            .where(inArray(taxonomyTerms.id, [termFive!.taxonomyTermId]));
        });
        await createDecisionBoundary({
          profileId: created.instance.instance.profileId!,
          name: five,
          taxonomyTermId: termFive!.taxonomyTermId,
        });
      },
    });
    const key = {
      processInstanceId: instance.instance.id,
      authUserId: setup.user.id,
    };
    await resolveVoterAddress({
      ...key,
      address: 'inside area five',
      geocode: async () => [{ lat: 40.5, lng: -73.5 }],
    });
    await affirmVoterAttestation(key);
    return { setup, instance, proposals };
  };

  it('given an Area 5 voter picks a proposal outside Area 5, then the vote is refused as outside their category and nothing is written', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await enrolInAreaFive(
      testData,
      task.id,
      onTestFinished,
    );
    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[1]!.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'VoteOutsideCategoryError' } });
    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { processInstanceId: instance.instance.id },
      }),
    ).resolves.toBeUndefined();
  });

  it('given an Area 5 voter picks an Area 5 proposal, then the vote is written', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, proposals } = await enrolInAreaFive(
      testData,
      task.id,
      onTestFinished,
    );
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: [proposals[0]!.id],
    });

    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { id: result.id },
        columns: { id: true },
      }),
    ).resolves.toEqual({ id: result.id });
  });
});

describe.concurrent('submitVote on a decision that is not public', () => {
  it('given a decision with no Public role, when a confirmed account outside the decision votes, then the vote is refused and nothing is written', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 1,
    });
    const outsider = await createGatingCallers(onTestFinished).userJwt();

    await expect(
      outsider.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { processInstanceId: instance.instance.id },
      }),
    ).resolves.toBeUndefined();
  });

  it('given a decision with no Public role, when an account in the network but outside the decision votes, then the vote is refused and nothing is written', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 1,
    });
    const outsider = await createGatingCallers(onTestFinished).networkJwt();

    await expect(
      outsider.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { processInstanceId: instance.instance.id },
      }),
    ).resolves.toBeUndefined();
  });
});

describe.concurrent('submitVote on a public decision', () => {
  it('given a decision whose Public role grants the vote, when an anonymous session votes, then the vote is refused at the tier gate and nothing is written', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 1,
    });
    await testData.makeDecisionPublic(instance.profileId);
    const anonymous = await createGatingCallers(onTestFinished).anonJwt();

    await expectFailsAccessTierGate(
      anonymous.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id],
      }),
      'anon',
    );
    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { processInstanceId: instance.instance.id },
      }),
    ).resolves.toBeUndefined();
  });

  it('given a decision whose Public role grants the vote, when a confirmed account outside the network and the decision votes, then the submission is written', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 1,
    });
    await testData.makeDecisionPublic(instance.profileId);
    const caller = await createGatingCallers(onTestFinished).userJwt();

    const result = await caller.decision.submitVote({
      processInstanceId: instance.instance.id,
      selectedProposalIds: [proposals[0]!.id],
    });

    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { id: result.id },
        columns: { processInstanceId: true },
      }),
    ).resolves.toEqual({ processInstanceId: instance.instance.id });
  });

  it('given a decision whose Public role grants reading only, when a confirmed account outside the decision votes, then the vote is refused and nothing is written', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instance, proposals } = await setupVotingInstance(testData, {
      proposalCount: 1,
    });
    await testData.makeDecisionPublic(
      instance.profileId,
      TEST_PERMISSION_BITS.READ,
    );
    const caller = await createGatingCallers(onTestFinished).userJwt();

    await expect(
      caller.decision.submitVote({
        processInstanceId: instance.instance.id,
        selectedProposalIds: [proposals[0]!.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { processInstanceId: instance.instance.id },
      }),
    ).resolves.toBeUndefined();
  });
});
