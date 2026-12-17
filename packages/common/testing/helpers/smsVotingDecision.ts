import { mockCollab, textFragment } from '@op/collab/testing';
import { ProcessStatus } from '@op/db/schema';

import { parseProposalData } from '../../src/services/decision/proposalDataSchema';
import type { DecisionSchemaDefinition } from '../../src/services/decision/schemas/types';
import { submitProposal } from '../../src/services/decision/submitProposal';
import type { TestDecisionsDataManager } from './TestDecisionsDataManager';

export interface SmsVotingRules {
  voterBudget?: number;
  maxVotesPerMember?: number;
  ranked?: boolean;
  enrolment?: boolean;
}

const votingSchema = (
  name: string,
  { enrolment, ...voting }: SmsVotingRules,
): DecisionSchemaDefinition => ({
  id: 'sms-ballot-writes',
  version: '1.0.0',
  name,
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
        // No blocks passes every proposal, however many a test seeds.
        blocks: [],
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

const formSchema = {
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

export interface VotingProposalInput {
  title: string;
  cost: number;
}

export const seedVotingDecision = async ({
  testData,
  name,
  voting,
  proposals,
}: {
  testData: TestDecisionsDataManager;
  // The instance keeps this name exactly; the SMS replies read it.
  name?: string;
  voting: SmsVotingRules;
  proposals: readonly VotingProposalInput[];
}) => {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
    processSchema: votingSchema(name ?? 'SMS ballot writes', voting),
    proposalTemplate: formSchema,
    ...(name === undefined ? {} : { processName: name, instanceName: name }),
  });
  const instanceId = setup.instance.instance.id;
  const submitted: Awaited<ReturnType<typeof submitProposal>>[] = [];
  for (const { title, cost } of proposals) {
    const draft = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title, budget: cost },
    });
    const { collaborationDocId } = parseProposalData(draft.proposalData);
    if (!collaborationDocId) {
      throw new Error(
        `Draft ${draft.id} was created without a collaboration document`,
      );
    }
    mockCollab.setDocFragmentResponses(collaborationDocId, {
      title: textFragment(title),
      budget: textFragment(JSON.stringify({ amount: cost, currency: 'USD' })),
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
  return {
    key: { authUserId: setup.user.id, instanceId },
    user: setup.user,
    submitted,
    proposals: proposals.map((input, index) => {
      const proposal = submitted[index];
      if (!proposal || proposal.shortCode === null) {
        throw new Error(
          `Proposal "${input.title}" was submitted without a code`,
        );
      }
      return { ...input, id: proposal.id, code: proposal.shortCode };
    }),
  };
};

export const seedSmsVotingDecision = async (
  testData: TestDecisionsDataManager,
  voting: SmsVotingRules,
  budgets: readonly number[],
) => {
  const seeded = await seedVotingDecision({
    testData,
    voting,
    proposals: budgets.map((cost, index) => ({
      title: `Proposal ${index + 1}`,
      cost,
    })),
  });
  return {
    key: seeded.key,
    codes: seeded.proposals.map((proposal) => proposal.code),
    submitted: seeded.submitted,
    user: seeded.user,
  };
};
