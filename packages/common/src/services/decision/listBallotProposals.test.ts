import { mockCollab, textFragment } from '@op/collab/testing';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { ProcessStatus, ProposalStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { getBallotProposalByCode } from './getBallotProposalByCode';
import { resolvePhases } from './instancePhases';
import { listBallotProposals } from './listBallotProposals';
import { parseProposalData } from './proposalDataSchema';
import { rejectProposal } from './rejectProposal';
import { RejectionReason } from './schemas/rejectProposal';
import type { DecisionSchemaDefinition } from './schemas/types';
import { submitProposal } from './submitProposal';

const votingSchema: DecisionSchemaDefinition = {
  id: 'sms-ballot-reads',
  version: '1.0.0',
  name: 'SMS ballot reads',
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
        voting: { submit: true, voterBudget: 1_000_000 },
      },
    },
  ],
};

const proposalTemplate = {
  type: 'object',
  required: ['title'],
  'x-field-order': ['title', 'budget', 'summary'],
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
    summary: { type: 'string', title: 'Summary', 'x-format': 'long-text' },
  },
};

const readInstance = async (instanceId: string) => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: {
      id: true,
      instanceData: true,
      currentStateId: true,
      processId: true,
    },
  });
  if (!instance) {
    throw new Error(`Instance ${instanceId} not found`);
  }
  return resolvePhases({ instance });
};

const seedVotingDecision = async (
  testData: TestDecisionsDataManager,
  proposals: ReadonlyArray<{
    title: string;
    budget: number;
    description?: string;
  }>,
) => {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
    processSchema: votingSchema,
    proposalTemplate,
  });
  const instanceId = setup.instance.instance.id;
  const submitted = [];
  for (const { title, budget, description } of proposals) {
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
      ...(description ? { summary: textFragment(description) } : {}),
    });
    submitted.push(
      await submitProposal({
        data: { proposalId: draft.id },
        authUserId: setup.user.id,
      }),
    );
  }
  return { setup, instanceId, submitted };
};

const entryVotingSchema: DecisionSchemaDefinition = {
  ...votingSchema,
  id: 'sms-ballot-entry-reads',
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
          voterBudget: 1_000_000,
          voterCostField: 'cost',
        },
      },
    },
  ],
};

// The entries' form: its cost field and body field are not on the instance template.
const entryForm = {
  type: 'object',
  required: ['title'],
  'x-field-order': ['title', 'cost', 'entryDescription'],
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    cost: {
      type: 'object',
      title: 'Cost',
      'x-format': 'money',
      properties: {
        amount: { type: 'number' },
        currency: { type: 'string', default: 'USD' },
      },
    },
    entryDescription: {
      type: 'string',
      title: 'Entry description',
      'x-format': 'long-text',
    },
  },
};

const dotsEntryForm = {
  ...entryForm,
  properties: {
    ...entryForm.properties,
    cost: {
      type: 'number',
      title: 'Cost',
      'x-unit': { kind: 'custom', label: 'dots' },
    },
  },
};

// The voting phase's form, which sets the unit of the voter budget.
const votingForm = {
  type: 'object',
  required: ['title'],
  properties: {
    title: entryForm.properties.title,
    cost: entryForm.properties.cost,
  },
};

const uncappedEntryVotingSchema: DecisionSchemaDefinition = {
  ...entryVotingSchema,
  id: 'sms-ballot-entry-reads-uncapped',
  phases: [
    entryVotingSchema.phases[0],
    {
      id: 'voting',
      name: 'Voting',
      rules: {
        proposals: { submit: false },
        voting: { submit: true, voterCostField: 'cost' },
      },
    },
  ],
};

/**
 * A voting phase that charges from `cost`, holding one submitted proposal per
 * item, each written under `entryForm` (or `dotsEntryForm` when `inDots`).
 * No phase names either form.
 */
const seedEntryVoting = async (
  testData: TestDecisionsDataManager,
  items: ReadonlyArray<{
    title: string;
    cost: number;
    description: string;
    inDots?: boolean;
  }>,
  processSchema: DecisionSchemaDefinition = entryVotingSchema,
) => {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
    processSchema,
    proposalTemplate,
  });
  const instanceId = setup.instance.instance.id;
  const [form, dotsForm, phaseForm] = await Promise.all(
    [entryForm, dotsEntryForm, votingForm].map((schema) =>
      testData.createFormSchema({
        processInstanceId: instanceId,
        name: 'Ballot entry',
        schema,
      }),
    ),
  );
  if (!form || !dotsForm || !phaseForm) {
    throw new Error('A ballot form was not created');
  }
  await testData.setPhaseFormSchemaId({
    instanceId,
    phaseId: 'voting',
    formSchemaId: phaseForm.id,
  });
  for (const { title, cost, description, inDots } of items) {
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title },
      status: ProposalStatus.SUBMITTED,
      formSchemaId: inDots ? dotsForm.id : form.id,
    });
    const { collaborationDocId } = parseProposalData(proposal.proposalData);
    if (!collaborationDocId) {
      throw new Error(
        `Proposal ${proposal.id} was created without a collaboration document`,
      );
    }
    mockCollab.setDocFragmentResponses(collaborationDocId, {
      title: textFragment(title),
      cost: textFragment(
        inDots
          ? String(cost)
          : JSON.stringify({ amount: cost, currency: 'USD' }),
      ),
      entryDescription: textFragment(description),
    });
  }
  await testData.advancePhase({
    instanceId,
    fromPhaseId: 'submission',
    toPhaseId: 'voting',
  });
  return { instanceId };
};

const mixedUnitEntries = [
  {
    title: 'Crosswalk lighting',
    cost: 85_000,
    description: 'Lights at the crossing.',
  },
  {
    title: 'Bench repair',
    cost: 3,
    description: 'New slats.',
    inDots: true,
  },
];

describe.concurrent('listBallotProposals', () => {
  it('given three submitted proposals in a voting phase, when the ballot is listed, then they come back in code order with their titles and costs', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await seedVotingDecision(testData, [
      { title: 'Crosswalk lighting', budget: 85_000 },
      { title: 'Rec center hours', budget: 240_000 },
      { title: 'Tree planting', budget: 150_000 },
    ]);
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });

    const page = await listBallotProposals({
      instance: await readInstance(instanceId),
      limit: 10,
    });

    expect(
      page.items.map(({ code, title, cost }) => [code, title, cost]),
    ).toEqual([
      [101, 'Crosswalk lighting', '$85,000'],
      [102, 'Rec center hours', '$240,000'],
      [103, 'Tree planting', '$150,000'],
    ]);
    expect(page.nextCursor).toBeNull();
    expect(setup.instance.instance.id).toBe(instanceId);
  });

  it('given one proposal whose cost is not a valid amount, when the ballot is listed, then the page still comes back and only that proposal has no cost', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, submitted } = await seedVotingDecision(testData, [
      { title: 'Crosswalk lighting', budget: 85_000 },
      { title: 'Rec center hours', budget: 240_000 },
    ]);
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });
    const broken = parseProposalData(submitted[1]?.proposalData);
    if (!broken.collaborationDocId) {
      throw new Error('The second proposal has no collaboration document');
    }
    mockCollab.setDocFragmentResponses(broken.collaborationDocId, {
      title: textFragment('Rec center hours'),
      budget: textFragment('about a quarter million'),
    });

    const page = await listBallotProposals({
      instance: await readInstance(instanceId),
      limit: 10,
    });

    expect(
      page.items.map(({ code, title, cost }) => [code, title, cost]),
    ).toEqual([
      [101, 'Crosswalk lighting', '$85,000'],
      [102, 'Rec center hours', null],
    ]);
  });

  it('given more proposals than one page holds, when the next page is asked for after the cursor, then it starts at the next code and ends the paging', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId } = await seedVotingDecision(testData, [
      { title: 'One', budget: 1 },
      { title: 'Two', budget: 2 },
      { title: 'Three', budget: 3 },
    ]);
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });
    const instance = await readInstance(instanceId);

    const first = await listBallotProposals({ instance, limit: 2 });
    const second = await listBallotProposals({
      instance,
      limit: 2,
      after: first.nextCursor ?? undefined,
    });

    expect(first.items.map(({ code }) => code)).toEqual([101, 102]);
    expect(first.nextCursor).toBe(102);
    expect(second.items.map(({ code }) => code)).toEqual([103]);
    expect(second.nextCursor).toBeNull();
  });

  it('given a rejected proposal and a draft beside a submitted one, when the ballot is listed, then only the submitted proposal is on it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, submitted } = await seedVotingDecision(
      testData,
      [
        { title: 'Kept', budget: 10 },
        { title: 'Rejected', budget: 20 },
      ],
    );
    await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Draft', budget: 30 },
    });
    await rejectProposal({
      proposalId: submitted[1]!.id,
      reason: RejectionReason.INELIGIBLE,
      user: setup.user,
    });
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });

    const page = await listBallotProposals({
      instance: await readInstance(instanceId),
      limit: 10,
    });

    expect(page.items.map(({ title }) => title)).toEqual(['Kept']);
  });

  it('given entries whose rows name a form their voting phase does not, when the ballot is listed, then each cost comes from the form on the row', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId } = await seedEntryVoting(testData, [
      {
        title: 'Crosswalk lighting',
        cost: 85_000,
        description: 'Lights at the crossing.',
      },
      {
        title: 'Tree planting',
        cost: 150_000,
        description: 'Shade on the main street.',
      },
    ]);

    const page = await listBallotProposals({
      instance: await readInstance(instanceId),
      limit: 10,
    });

    expect(page.items.map(({ title, cost }) => [title, cost])).toEqual([
      ['Crosswalk lighting', '$85,000'],
      ['Tree planting', '$150,000'],
    ]);
  });

  it('given a budget in USD, when the ballot is listed, then an entry whose form prices its cost in dots shows no cost', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId } = await seedEntryVoting(testData, mixedUnitEntries);

    const page = await listBallotProposals({
      instance: await readInstance(instanceId),
      limit: 10,
    });

    expect(page.items.map(({ title, cost }) => [title, cost])).toEqual([
      ['Crosswalk lighting', '$85,000'],
      ['Bench repair', null],
    ]);
  });

  it('given no voter budget, when the ballot is listed, then each entry shows its cost in its own unit', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId } = await seedEntryVoting(
      testData,
      mixedUnitEntries,
      uncappedEntryVotingSchema,
    );

    const page = await listBallotProposals({
      instance: await readInstance(instanceId),
      limit: 10,
    });

    expect(page.items.map(({ title, cost }) => [title, cost])).toEqual([
      ['Crosswalk lighting', '$85,000'],
      ['Bench repair', '3 dots'],
    ]);
  });
});

describe.concurrent('getBallotProposalByCode', () => {
  it('given a code on the ballot, when it is looked up, then the proposal comes back with its title, cost and summary', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId } = await seedVotingDecision(testData, [
      {
        title: 'Crosswalk lighting',
        budget: 85_000,
        description: 'Lights at the Fifth Avenue crossing.',
      },
    ]);
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });

    const proposal = await getBallotProposalByCode({
      instance: await readInstance(instanceId),
      code: 101,
    });

    expect(proposal).toMatchObject({
      code: 101,
      title: 'Crosswalk lighting',
      cost: '$85,000',
      summary: 'Lights at the Fifth Avenue crossing.',
    });
  });

  it('given a code no proposal in this decision has, when it is looked up, then nothing comes back', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId } = await seedVotingDecision(testData, [
      { title: 'Only one', budget: 5 },
    ]);
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });

    await expect(
      getBallotProposalByCode({
        instance: await readInstance(instanceId),
        code: 999,
      }),
    ).resolves.toBeNull();
  });

  it('given a rejected proposal, when its code is looked up, then nothing comes back because it is off the ballot', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, submitted } = await seedVotingDecision(
      testData,
      [{ title: 'Gone', budget: 5 }],
    );
    await rejectProposal({
      proposalId: submitted[0]!.id,
      reason: RejectionReason.INELIGIBLE,
      user: setup.user,
    });
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });

    await expect(
      getBallotProposalByCode({
        instance: await readInstance(instanceId),
        code: 101,
      }),
    ).resolves.toBeNull();
  });

  it('given an entry written under a form the instance template does not match, when its code is looked up, then its cost and summary come from that form', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId } = await seedEntryVoting(testData, [
      {
        title: 'Crosswalk lighting',
        cost: 85_000,
        description: 'Lights at the crossing.',
      },
    ]);

    const proposal = await getBallotProposalByCode({
      instance: await readInstance(instanceId),
      code: 101,
    });

    expect(proposal).toMatchObject({
      code: 101,
      title: 'Crosswalk lighting',
      cost: '$85,000',
      summary: 'Lights at the crossing.',
    });
  });
});
