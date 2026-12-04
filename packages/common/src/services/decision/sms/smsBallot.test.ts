import { mockCollab, textFragment } from '@op/collab/testing';
import { TestDecisionsDataManager } from '@op/common/testing';
import { ensureProposalCategoryTerms } from '@op/common/testing/data';
import { db, eq } from '@op/db/client';
import { ProcessStatus, ProposalStatus } from '@op/db/schema';
import {
  decisionVoterEnrolments,
  proposals,
  taxonomyTerms,
} from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { BallotCostError } from '../../../utils';
import { findBallotDraft } from '../ballotDraft';
import { parseProposalData } from '../proposalDataSchema';
import type { DecisionSchemaDefinition } from '../schemas/types';
import { submitProposal } from '../submitProposal';
import { affirmVoterAttestation, startVoterEnrolment } from '../voterEnrolment';
import {
  addSmsBallotPicks,
  moveSmsBallotPick,
  removeSmsBallotPick,
  summarizeSmsBallot,
} from './smsBallot';

interface VotingRules {
  voterBudget?: number;
  maxVotesPerMember?: number;
  ranked?: boolean;
  enrolment?: boolean;
}

const votingSchema = ({
  enrolment,
  ...voting
}: VotingRules): DecisionSchemaDefinition => ({
  id: 'sms-ballot-writes',
  version: '1.0.0',
  name: 'SMS ballot writes',
  description: 'A submission phase followed by a budgeted voting phase',
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      rules: {
        proposals: { submit: true },
        voting: { submit: false },
        advancement: { method: 'manual', needsApproval: false },
      },
      selectionPipeline: {
        version: '1.0.0',
        blocks: [{ id: 'all', type: 'limit', count: 10 }],
      },
    },
    {
      id: 'voting',
      name: 'Voting',
      rules: {
        proposals: { submit: false },
        voting: {
          submit: true,
          ...(enrolment ? { enrolment: { attestation: 'I live here' } } : {}),
          ...voting,
        },
      },
    },
  ],
});

const proposalTemplate = {
  type: 'object',
  required: ['title'],
  'x-field-order': ['title', 'budget'],
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    budget: {
      type: 'object',
      title: 'Budget',
      'x-format': 'money',
      properties: {
        amount: { type: 'number' },
        currency: { type: 'string', default: 'USD' },
      },
    },
  },
};

const DOTS = { kind: 'custom', label: 'dots' } as const;

const titleField = { type: 'string', title: 'Title', 'x-format': 'short-text' };

const dotsCostTemplate = {
  type: 'object',
  required: ['title'],
  properties: {
    title: titleField,
    cost: { type: 'number', title: 'Cost', 'x-unit': DOTS },
  },
};

const usdCostForm = {
  type: 'object',
  required: ['title'],
  properties: {
    title: titleField,
    cost: {
      type: 'object',
      title: 'Cost',
      'x-format': 'money',
      properties: {
        amount: { type: 'number' },
        currency: { type: 'string', default: 'USD' },
      },
    },
  },
};

const budgetVotingSchema: DecisionSchemaDefinition = {
  id: 'sms-ballot-budget',
  version: '1.0.0',
  name: 'SMS ballot budget',
  description: 'A submission phase followed by a voting phase capped in dots',
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      rules: {
        proposals: { submit: true },
        voting: { submit: false },
        advancement: { method: 'manual', needsApproval: false },
      },
      selectionPipeline: {
        version: '1.0.0',
        blocks: [{ id: 'all', type: 'limit', count: 10 }],
      },
    },
    {
      id: 'voting',
      name: 'Voting',
      rules: {
        proposals: { submit: false },
        voting: { submit: true, voterBudget: 10, voterCostField: 'cost' },
      },
    },
  ],
};

const seedCostProposal = async ({
  testData,
  userEmail,
  instanceId,
  title,
  cost,
  formSchemaId,
}: {
  testData: TestDecisionsDataManager;
  userEmail: string;
  instanceId: string;
  title: string;
  cost: string;
  formSchemaId?: string;
}) => {
  const proposal = await testData.createProposal({
    userEmail,
    processInstanceId: instanceId,
    proposalData: { title },
    status: ProposalStatus.SUBMITTED,
    ...(formSchemaId ? { formSchemaId } : {}),
  });
  const { collaborationDocId } = parseProposalData(proposal.proposalData);
  if (!collaborationDocId) {
    throw new Error(`Proposal ${proposal.id} has no collaboration document`);
  }
  mockCollab.setDocFragments(collaborationDocId, { title, cost });
};

const seedVotingDecision = async (
  testData: TestDecisionsDataManager,
  voting: VotingRules,
  budgets: readonly number[],
) => {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
    processSchema: votingSchema(voting),
    proposalTemplate,
  });
  const instanceId = setup.instance.instance.id;
  const submitted = [];
  for (const [index, budget] of budgets.entries()) {
    const title = `Proposal ${index + 1}`;
    const draft = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title, budget },
    });
    const { collaborationDocId } = parseProposalData(draft.proposalData);
    if (!collaborationDocId) {
      throw new Error(
        `Draft ${draft.id} was created without a collaboration document`,
      );
    }
    mockCollab.setDocFragmentResponses(collaborationDocId, {
      title: textFragment(title),
      budget: textFragment(JSON.stringify({ amount: budget, currency: 'USD' })),
    });
    submitted.push(
      await submitProposal({
        data: { proposalId: draft.id },
        authUserId: setup.user.id,
      }),
    );
  }
  await testData.advancePhase({
    instanceId,
    fromPhaseId: 'submission',
    toPhaseId: 'voting',
  });
  // Short codes are claimed on submission, in order, starting at 101.
  const codes = budgets.map((_, index) => 101 + index);
  return {
    key: { authUserId: setup.user.id, instanceId },
    codes,
    submitted,
    user: setup.user,
  };
};

describe.concurrent('smsBallot', () => {
  it('reads the enrolled voter’s district label into the summary', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { key } = await seedVotingDecision(
      testData,
      { voterBudget: 1000, enrolment: true },
      [100],
    );
    const label = `District 5 ${task.id}`;
    const [term] = await ensureProposalCategoryTerms([label]);
    if (!term) {
      throw new Error('Seeding produced no term');
    }
    onTestFinished(async () => {
      await db
        .delete(taxonomyTerms)
        .where(eq(taxonomyTerms.id, term.taxonomyTermId));
    });
    await startVoterEnrolment({
      processInstanceId: key.instanceId,
      authUserId: key.authUserId,
    });
    // Stands in for resolveVoterAddress, which needs boundary and geocode
    // fixtures this label read does not.
    await db
      .update(decisionVoterEnrolments)
      .set({ taxonomyTermId: term.taxonomyTermId })
      .where(eq(decisionVoterEnrolments.processInstanceId, key.instanceId));
    await affirmVoterAttestation({
      processInstanceId: key.instanceId,
      authUserId: key.authUserId,
    });

    const summary = await summarizeSmsBallot(key);

    expect(summary.termLabel).toBe(label);
  });

  it('adds picks in order, prices them, and reports the remaining budget', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { key, codes } = await seedVotingDecision(
      testData,
      { voterBudget: 1000 },
      [100, 250],
    );

    const added = await addSmsBallotPicks({ ...key, codes });

    expect(added.hadPicks).toBe(false);
    expect(added.results).toEqual([
      {
        status: 'added',
        position: 1,
        pick: expect.objectContaining({ code: codes[0], cost: 100 }),
      },
      {
        status: 'added',
        position: 2,
        pick: expect.objectContaining({ code: codes[1], cost: 250 }),
      },
    ]);
    expect(added.summary).toMatchObject({
      budget: 1000,
      allocated: 350,
      remaining: 650,
    });
    expect(added.summary.picks.map((pick) => pick.code)).toEqual(codes);

    const summary = await summarizeSmsBallot(key);
    expect(summary).toEqual(added.summary);
  });

  it('reports a duplicate with its position and an unknown code as unknown', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { key, codes } = await seedVotingDecision(testData, {}, [100]);
    const code = codes[0];
    if (code === undefined) {
      throw new Error('Seeding produced no code');
    }

    const twice = await addSmsBallotPicks({ ...key, codes: [code, code] });
    expect(twice.results.map((result) => result.status)).toEqual([
      'added',
      'duplicate',
    ]);

    const again = await addSmsBallotPicks({ ...key, codes: [code, 999_999] });

    expect(again.hadPicks).toBe(true);
    expect(again.results).toEqual([
      {
        status: 'duplicate',
        position: 1,
        pick: expect.objectContaining({ code }),
      },
      { status: 'unknown', code: 999_999 },
    ]);

    const empty = await addSmsBallotPicks({ ...key, codes: [] });
    expect(empty.results).toEqual([]);
    expect(empty.hadPicks).toBe(true);
    expect(empty.summary.picks.map((pick) => pick.code)).toEqual([code]);
  });

  it('answers a voter with no draft with not on the ballot and an empty summary, creating nothing', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { key, codes } = await seedVotingDecision(testData, {}, [100]);
    const code = codes[0];
    if (code === undefined) {
      throw new Error('Seeding produced no code');
    }

    const removed = await removeSmsBallotPick({ ...key, code });
    expect(removed.change).toEqual({ status: 'not_on_ballot', code });
    expect(removed.summary.picks).toEqual([]);

    const moved = await moveSmsBallotPick({ ...key, code, position: 1 });
    expect(moved.change).toEqual({ status: 'not_on_ballot', code });
    expect(moved.summary.picks).toEqual([]);

    await expect(
      findBallotDraft({
        processInstanceId: key.instanceId,
        authUserId: key.authUserId,
      }),
    ).resolves.toBeNull();
  });

  it('repairs the draft when a picked proposal is soft-deleted and refuses its code as unknown', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { key, codes, submitted } = await seedVotingDecision(
      testData,
      { voterBudget: 1000 },
      [100, 250],
    );
    await addSmsBallotPicks({ ...key, codes });
    const deletedId = submitted[0]?.id;
    const deletedCode = codes[0];
    if (deletedId === undefined || deletedCode === undefined) {
      throw new Error('Seeding produced no proposal');
    }

    // Mirrors the soft delete unmergeProposal writes. A hard delete would
    // cascade the pick row away and never exercise the repair.
    await db
      .update(proposals)
      .set({ deletedAt: new Date().toISOString() })
      .where(eq(proposals.id, deletedId));

    const summary = await summarizeSmsBallot(key);
    expect(summary.picks.map((pick) => pick.code)).toEqual([codes[1]]);

    // The repair must reach the database, not only the re-filtered read.
    const draft = await findBallotDraft({
      processInstanceId: key.instanceId,
      authUserId: key.authUserId,
    });
    if (!draft) {
      throw new Error('The draft disappeared after the repair');
    }
    const persisted = await db.query.decisionsVoteDraftProposals.findMany({
      where: { voteDraftId: draft.id },
      columns: { proposalId: true, rank: true },
    });
    expect(persisted).toEqual([{ proposalId: submitted[1]?.id, rank: 1 }]);

    const readded = await addSmsBallotPicks({ ...key, codes: [deletedCode] });
    expect(readded.results).toEqual([{ status: 'unknown', code: deletedCode }]);
    expect(readded.summary.picks.map((pick) => pick.code)).toEqual([codes[1]]);
  });

  it('refuses a pick past maxVotesPerMember and one past the budget', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { key, codes } = await seedVotingDecision(
      testData,
      { voterBudget: 1000, maxVotesPerMember: 2 },
      [600, 500, 100],
    );

    const outcome = await addSmsBallotPicks({ ...key, codes });

    expect(outcome.results.map((result) => result.status)).toEqual([
      'added',
      'over_budget',
      'added',
    ]);
    expect(outcome.summary.allocated).toBe(700);

    const fourth = await addSmsBallotPicks({ ...key, codes: [codes[1] ?? 0] });
    expect(fourth.results[0]).toMatchObject({
      status: 'limit_reached',
      limit: 2,
    });
  });

  it('removes a pick by code and reports a missing code as not on the ballot', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { key, codes } = await seedVotingDecision(
      testData,
      { voterBudget: 1000 },
      [100, 250],
    );
    await addSmsBallotPicks({ ...key, codes });
    const code = codes[0];
    if (code === undefined) {
      throw new Error('Seeding produced no code');
    }

    const removed = await removeSmsBallotPick({ ...key, code });

    expect(removed.change).toEqual({
      status: 'removed',
      position: 1,
      pick: expect.objectContaining({ code, cost: null }),
    });
    expect(removed.summary.picks.map((pick) => pick.code)).toEqual([codes[1]]);
    expect(removed.summary.allocated).toBe(250);

    const missing = await removeSmsBallotPick({ ...key, code: 999_999 });
    expect(missing.change).toEqual({ status: 'not_on_ballot', code: 999_999 });
    expect(missing.summary.picks.map((pick) => pick.code)).toEqual([codes[1]]);
  });

  it('moves a pick to a clamped position and returns the new order', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { key, codes } = await seedVotingDecision(
      testData,
      { voterBudget: 1000, ranked: true },
      [100, 250, 400],
    );
    await addSmsBallotPicks({ ...key, codes });
    const lastCode = codes[2];
    if (lastCode === undefined) {
      throw new Error('Seeding produced no code');
    }

    const moved = await moveSmsBallotPick({
      ...key,
      code: lastCode,
      position: 1,
    });

    expect(moved.change).toMatchObject({ status: 'moved', position: 1 });
    expect(moved.summary.picks.map((pick) => pick.code)).toEqual([
      codes[2],
      codes[0],
      codes[1],
    ]);

    const persisted = await summarizeSmsBallot(key);
    expect(persisted.picks.map((pick) => pick.code)).toEqual([
      codes[2],
      codes[0],
      codes[1],
    ]);

    const low = await moveSmsBallotPick({
      ...key,
      code: lastCode,
      position: 0,
    });
    expect(low.change).toMatchObject({ status: 'moved', position: 1 });

    const clamped = await moveSmsBallotPick({
      ...key,
      code: lastCode,
      position: 99,
    });
    expect(clamped.change).toMatchObject({ status: 'moved', position: 3 });

    const missing = await moveSmsBallotPick({
      ...key,
      code: 999_999,
      position: 1,
    });
    expect(missing.change).toEqual({ status: 'not_on_ballot', code: 999_999 });
  });

  it('given a budget in dots, when a voter picks proposals by code, then one priced in dots is added and one whose own form prices the cost in another unit is refused', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: budgetVotingSchema,
      proposalTemplate: dotsCostTemplate,
    });
    const instanceId = setup.instance.instance.id;
    const usdForm = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'USD entry',
      schema: usdCostForm,
    });

    const seeded = [
      { title: 'In dots', cost: '3', formSchemaId: undefined },
      {
        title: 'In dollars',
        cost: JSON.stringify({ amount: 3, currency: 'USD' }),
        formSchemaId: usdForm.id,
      },
    ];
    for (const proposal of seeded) {
      await seedCostProposal({
        testData,
        userEmail: setup.userEmail,
        instanceId,
        ...proposal,
      });
    }
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });
    const pick = (code: number) =>
      addSmsBallotPicks({
        authUserId: setup.user.id,
        instanceId,
        codes: [code],
      });

    const added = await pick(101);
    expect(added.results).toMatchObject([
      { status: 'added', pick: { title: 'In dots', cost: 3 } },
    ]);

    await expect(pick(102)).rejects.toBeInstanceOf(BallotCostError);
  });

  it('given the submission phase names a USD form and the voting phase names none, when a voter picks a proposal written under that form, then it is added and the budget is in dollars', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: budgetVotingSchema,
      proposalTemplate: dotsCostTemplate,
    });
    const instanceId = setup.instance.instance.id;
    const usdForm = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'USD entry',
      schema: usdCostForm,
    });
    await testData.setPhaseFormSchemaId({
      instanceId,
      phaseId: 'submission',
      formSchemaId: usdForm.id,
    });
    await seedCostProposal({
      testData,
      userEmail: setup.userEmail,
      instanceId,
      title: 'In dollars',
      cost: JSON.stringify({ amount: 3, currency: 'USD' }),
      formSchemaId: usdForm.id,
    });
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });

    const added = await addSmsBallotPicks({
      authUserId: setup.user.id,
      instanceId,
      codes: [101],
    });

    expect(added.results).toMatchObject([
      { status: 'added', pick: { title: 'In dollars', cost: 3 } },
    ]);
    expect(added.summary).toMatchObject({
      unit: { kind: 'currency', code: 'USD' },
      budget: 10,
      remaining: 7,
    });
  });
});
