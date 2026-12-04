import { TestDecisionsDataManager } from '@op/common/testing';
import { ProcessStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import type { DecisionSchemaDefinition } from '../schemas/types';
import { getSmsVotingDecision } from './getSmsVotingDecision';

const titleField = { type: 'string', title: 'Title', 'x-format': 'short-text' };

const dotsCostTemplate = {
  type: 'object',
  required: ['title'],
  properties: {
    title: titleField,
    cost: {
      type: 'number',
      title: 'Cost',
      'x-unit': { kind: 'custom', label: 'dots' },
    },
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
  id: 'sms-voting-decision-budget',
  version: '1.0.0',
  name: 'SMS voting decision budget',
  description: 'A submission phase followed by a voting phase capped at 10',
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      rules: {
        proposals: { submit: true },
        voting: { submit: false },
        advancement: { method: 'manual', needsApproval: false },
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

describe.concurrent('getSmsVotingDecision', () => {
  it('given a voting phase with a budget, then the budget is in the unit of the instance template when no phase names a form, and of the form an earlier phase names', async ({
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
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });
    const readBudget = async () =>
      (
        await getSmsVotingDecision({
          authUserId: setup.user.id,
          decisionSlug: setup.instance.slug,
        })
      ).budget;

    expect(await readBudget()).toBe('10 dots');

    const form = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Entry',
      schema: usdCostForm,
    });
    await testData.setPhaseFormSchemaId({
      instanceId,
      phaseId: 'submission',
      formSchemaId: form.id,
    });

    expect(await readBudget()).toBe('$10');
  });
});
