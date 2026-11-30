import { mockCollab } from '@op/collab/testing';
import {
  TestDecisionsDataManager,
  schemaWithRankedBudgetPipeline,
} from '@op/common/testing';
import { db, eq, inArray } from '@op/db/client';
import {
  ProcessStatus,
  ProposalStatus,
  formSchemas,
  proposals,
} from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { ValidationError } from '../../utils';
import { getPhaseProposalCosts } from './getPhaseProposalCosts';
import { parseProposalData } from './proposalDataSchema';
import type { DecisionSchemaDefinition } from './schemas/types';

const unpricedTemplate = {
  type: 'object',
  properties: {
    title: { type: 'string', 'x-format': 'short-text' },
    budget: { type: 'string', 'x-format': 'short-text' },
  },
};

const euroTemplate = {
  type: 'object',
  properties: {
    title: { type: 'string', 'x-format': 'short-text' },
    budget: {
      type: 'object',
      'x-format': 'money',
      properties: {
        amount: { type: 'number' },
        currency: { type: 'string', default: 'EUR' },
      },
    },
  },
};

const schemaWithUnpricedBudget: DecisionSchemaDefinition = {
  ...schemaWithRankedBudgetPipeline,
  id: 'ranked-budget-unpriced-schema',
  proposalTemplate: unpricedTemplate,
};

async function seedInstance(
  testData: TestDecisionsDataManager,
  processSchema: DecisionSchemaDefinition,
) {
  const setup = await testData.createDecisionSetup({
    processSchema,
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
  });
  const { instance } = setup.instance;
  const votingPhase = instance.instanceData.phases.find(
    (phase) => phase.phaseId === 'voting',
  );
  if (!votingPhase) {
    throw new Error('Fixture has no voting phase');
  }

  return { setup, instance, votingPhase };
}

describe.concurrent('getPhaseProposalCosts', () => {
  it('prices the phase proposals from their live documents', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, votingPhase } = await seedInstance(
      testData,
      schemaWithRankedBudgetPipeline,
    );
    const created = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.id,
      proposalData: {
        title: `Priced ${task.id}`,
        budget: { amount: 1, currency: 'USD' },
      },
      status: ProposalStatus.SUBMITTED,
    });
    const { collaborationDocId } = parseProposalData(created.proposalData);
    if (!collaborationDocId) {
      throw new Error('Proposal has no collaboration document');
    }
    mockCollab.setDocFragments(collaborationDocId, {
      title: `Priced ${task.id}`,
      budget: JSON.stringify({ amount: 250, currency: 'USD' }),
    });
    const [row] = await db
      .select()
      .from(proposals)
      .where(eq(proposals.id, created.id));
    if (!row) {
      throw new Error('Proposal row missing');
    }

    const costs = await getPhaseProposalCosts({
      instanceData: instance.instanceData,
      processId: instance.processId,
      phase: votingPhase,
      proposals: [row],
    });

    expect([...costs]).toEqual([
      [created.id, { amount: 250, unit: { kind: 'currency', code: 'USD' } }],
    ]);
  });

  it('gives a proposal an error when its form does not price the cost field', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, votingPhase } = await seedInstance(
      testData,
      schemaWithUnpricedBudget,
    );
    const created = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.id,
      proposalData: { title: `Unpriced ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });
    const [row] = await db
      .select()
      .from(proposals)
      .where(eq(proposals.id, created.id));
    if (!row) {
      throw new Error('Proposal row missing');
    }

    const costs = await getPhaseProposalCosts({
      instanceData: instance.instanceData,
      processId: instance.processId,
      phase: votingPhase,
      proposals: [row],
    });

    expect(costs.get(created.id)).toBeInstanceOf(ValidationError);
  });

  it('prices a proposal against its own form, not the instance template', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, votingPhase } = await seedInstance(
      testData,
      schemaWithRankedBudgetPipeline,
    );
    const created = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.id,
      proposalData: { title: `Own form ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });
    const [formSchema] = await db
      .insert(formSchemas)
      .values({
        processInstanceId: instance.id,
        name: `Unpriced form ${task.id}`,
        schema: unpricedTemplate,
      })
      .returning({ id: formSchemas.id });
    if (!formSchema) {
      throw new Error('Form schema not created');
    }
    const [row] = await db
      .update(proposals)
      .set({ formSchemaId: formSchema.id })
      .where(eq(proposals.id, created.id))
      .returning();
    if (!row) {
      throw new Error('Proposal row missing');
    }

    const costs = await getPhaseProposalCosts({
      instanceData: instance.instanceData,
      processId: instance.processId,
      phase: votingPhase,
      proposals: [row],
    });

    expect(costs.get(created.id)).toBeInstanceOf(ValidationError);
  });

  it('tags each cost with the unit of its own form', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, votingPhase } = await seedInstance(
      testData,
      schemaWithRankedBudgetPipeline,
    );
    const [dollars, euros] = await Promise.all(
      ['Dollars', 'Euros'].map((title) =>
        testData.createProposal({
          userEmail: setup.userEmail,
          processInstanceId: instance.id,
          proposalData: { title: `${title} ${task.id}` },
          status: ProposalStatus.SUBMITTED,
        }),
      ),
    );
    if (!dollars || !euros) {
      throw new Error('Proposals not created');
    }
    for (const [created, currency] of [
      [dollars, 'USD'],
      [euros, 'EUR'],
    ] as const) {
      const { collaborationDocId } = parseProposalData(created.proposalData);
      if (!collaborationDocId) {
        throw new Error('Proposal has no collaboration document');
      }
      mockCollab.setDocFragments(collaborationDocId, {
        budget: JSON.stringify({ amount: 5, currency }),
      });
    }
    const [formSchema] = await db
      .insert(formSchemas)
      .values({
        processInstanceId: instance.id,
        name: `Euro form ${task.id}`,
        schema: euroTemplate,
      })
      .returning({ id: formSchemas.id });
    if (!formSchema) {
      throw new Error('Form schema not created');
    }
    await db
      .update(proposals)
      .set({ formSchemaId: formSchema.id })
      .where(eq(proposals.id, euros.id));
    const rows = await db
      .select()
      .from(proposals)
      .where(inArray(proposals.id, [dollars.id, euros.id]));

    const costs = await getPhaseProposalCosts({
      instanceData: instance.instanceData,
      processId: instance.processId,
      phase: votingPhase,
      proposals: rows,
    });

    expect(costs.get(dollars.id)).toEqual({
      amount: 5,
      unit: { kind: 'currency', code: 'USD' },
    });
    expect(costs.get(euros.id)).toEqual({
      amount: 5,
      unit: { kind: 'currency', code: 'EUR' },
    });
  });
});
