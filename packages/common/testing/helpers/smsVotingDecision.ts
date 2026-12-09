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

const votingSchema = ({
  enrolment,
  ...voting
}: SmsVotingRules): DecisionSchemaDefinition => ({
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

export const seedSmsVotingDecision = async (
  testData: TestDecisionsDataManager,
  voting: SmsVotingRules,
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
