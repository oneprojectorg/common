import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { decisionProcesses } from '@op/db/schema';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { ConflictError } from '../../utils';
import {
  resolveEffectiveProposalTemplate,
  resolveProposalTemplate,
} from './resolveProposalTemplate';
import type { PhaseInstanceData } from './schemas/instanceData';
import type { ProposalTemplateSchema } from './types';

const proposalTemplate = {
  fields: [{ id: 'title', type: 'text', label: 'Title' }],
};

describe.concurrent('resolveProposalTemplate', () => {
  it('keeps the instance and its snapshot when the template is deleted', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { process, instance } = await testData.createDecisionSetup({
      instanceCount: 1,
      proposalTemplate,
    });

    await db
      .delete(decisionProcesses)
      .where(eq(decisionProcesses.id, process.id));

    const orphan = await db.query.processInstances.findFirst({
      where: { id: instance.instance.id },
    });
    expect(orphan).toBeDefined();
    expect(orphan?.processId).toBeNull();
    expect(orphan?.instanceData).toMatchObject({ proposalTemplate });

    await expect(
      resolveProposalTemplate(instance.instance.instanceData, null, null),
    ).resolves.toEqual(proposalTemplate);
  });

  it('has no template-level fallback without a template', async () => {
    await expect(resolveProposalTemplate({}, null, null)).resolves.toBeNull();
  });
});

describe.concurrent('resolveEffectiveProposalTemplate', () => {
  const template = (title: string): ProposalTemplateSchema => ({
    type: 'object',
    properties: { title: { type: 'string', title } },
  });
  const instanceTemplate = template('Instance');
  const submissionTemplate = template('Submission');

  const resolve = ({
    phases,
    phaseId,
  }: {
    phases: PhaseInstanceData[];
    phaseId: string;
  }) =>
    resolveEffectiveProposalTemplate({
      instance: {
        instanceData: { proposalTemplate: instanceTemplate },
        processId: null,
        phases,
      },
      phaseId,
    });

  it('reads the instance template, not a proposal template stored on the phase', async () => {
    // A phase read from its row still carries any `proposalTemplate` key stored in its data.
    const storedPhase = {
      phaseId: 'submission',
      proposalTemplate: submissionTemplate,
    };

    await expect(
      resolve({ phases: [storedPhase], phaseId: 'submission' }),
    ).resolves.toEqual({
      formSchemaId: null,
      formSchemaName: null,
      template: instanceTemplate,
    });
  });

  it('falls back to the instance template when no phase up to the phase has a proposal form', async () => {
    await expect(
      resolve({
        phases: [
          { phaseId: 'submission' },
          { phaseId: 'review' },
          {
            phaseId: 'results',
            formSchemas: [{ id: randomUUID(), type: 'proposal' }],
          },
        ],
        phaseId: 'review',
      }),
    ).resolves.toEqual({
      formSchemaId: null,
      formSchemaName: null,
      template: instanceTemplate,
    });
  });

  it('falls back to the instance template for a phase the instance does not have', async () => {
    await expect(
      resolve({
        phases: [{ phaseId: 'submission' }, { phaseId: 'develop' }],
        phaseId: 'removed',
      }),
    ).resolves.toEqual({
      formSchemaId: null,
      formSchemaName: null,
      template: instanceTemplate,
    });
  });

  it('takes the form linked to the nearest earlier phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instance } = await testData.createDecisionSetup({
      instanceCount: 1,
    });
    const linkedTemplate = template('Linked');
    const form = await testData.createFormSchema({
      processInstanceId: instance.instance.id,
      name: 'Develop form',
      schema: linkedTemplate,
    });

    await expect(
      resolve({
        phases: [
          { phaseId: 'submission' },
          {
            phaseId: 'develop',
            formSchemas: [{ id: form.id, type: 'proposal' }],
          },
          { phaseId: 'review' },
        ],
        phaseId: 'review',
      }),
    ).resolves.toEqual({
      formSchemaId: form.id,
      formSchemaName: 'Develop form',
      template: linkedTemplate,
    });
  });

  it('takes the form linked to an earlier phase over a proposal template stored on a nearer phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instance } = await testData.createDecisionSetup({
      instanceCount: 1,
    });
    const linkedTemplate = template('Linked');
    const form = await testData.createFormSchema({
      processInstanceId: instance.instance.id,
      name: 'Submission form',
      schema: linkedTemplate,
    });
    const storedNearerPhase = {
      phaseId: 'develop',
      proposalTemplate: template('Stale develop'),
    };

    await expect(
      resolve({
        phases: [
          {
            phaseId: 'submission',
            formSchemas: [{ id: form.id, type: 'proposal' }],
          },
          storedNearerPhase,
          { phaseId: 'review' },
        ],
        phaseId: 'review',
      }),
    ).resolves.toEqual({
      formSchemaId: form.id,
      formSchemaName: 'Submission form',
      template: linkedTemplate,
    });
  });

  it('throws a conflict when the phase it picks has two proposal forms', async () => {
    const twoProposalForms: PhaseInstanceData['formSchemas'] = [
      { id: randomUUID(), type: 'proposal' },
      { id: randomUUID(), type: 'proposal' },
    ];

    await expect(
      resolve({
        phases: [
          { phaseId: 'submission' },
          { phaseId: 'develop', formSchemas: twoProposalForms },
        ],
        phaseId: 'develop',
      }),
    ).rejects.toThrow(ConflictError);
    await expect(
      resolve({
        phases: [
          { phaseId: 'submission' },
          { phaseId: 'develop', formSchemas: twoProposalForms },
          { phaseId: 'review' },
        ],
        phaseId: 'review',
      }),
    ).rejects.toThrow(ConflictError);
  });
});
