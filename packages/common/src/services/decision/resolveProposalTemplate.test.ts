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
  const developTemplate = template('Develop');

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

  it('takes the template of the phase over the template of an earlier phase', async () => {
    await expect(
      resolve({
        phases: [
          { phaseId: 'submission', proposalTemplate: submissionTemplate },
          { phaseId: 'develop', proposalTemplate: developTemplate },
        ],
        phaseId: 'develop',
      }),
    ).resolves.toEqual({
      formSchemaId: null,
      formSchemaName: null,
      template: developTemplate,
    });
  });

  it('takes the template of the nearest earlier phase over the instance template', async () => {
    await expect(
      resolve({
        phases: [
          { phaseId: 'submission', proposalTemplate: submissionTemplate },
          { phaseId: 'develop', proposalTemplate: developTemplate },
          { phaseId: 'review' },
        ],
        phaseId: 'review',
      }),
    ).resolves.toEqual({
      formSchemaId: null,
      formSchemaName: null,
      template: developTemplate,
    });
  });

  it('falls back to the instance template when no phase up to the phase has one', async () => {
    await expect(
      resolve({
        phases: [
          { phaseId: 'submission' },
          { phaseId: 'review' },
          { phaseId: 'results', proposalTemplate: submissionTemplate },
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
        phases: [
          { phaseId: 'submission', proposalTemplate: submissionTemplate },
          { phaseId: 'develop', proposalTemplate: developTemplate },
        ],
        phaseId: 'removed',
      }),
    ).resolves.toEqual({
      formSchemaId: null,
      formSchemaName: null,
      template: instanceTemplate,
    });
  });

  it('takes the form linked to the nearest earlier phase over the template of a phase before it', async ({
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
          { phaseId: 'submission', proposalTemplate: submissionTemplate },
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

  it('throws a conflict when the phase it picks has two proposal forms', async () => {
    const twoProposalForms: PhaseInstanceData['formSchemas'] = [
      { id: randomUUID(), type: 'proposal' },
      { id: randomUUID(), type: 'proposal' },
    ];

    await expect(
      resolve({
        phases: [
          { phaseId: 'submission', proposalTemplate: submissionTemplate },
          { phaseId: 'develop', formSchemas: twoProposalForms },
        ],
        phaseId: 'develop',
      }),
    ).rejects.toThrow(ConflictError);
    await expect(
      resolve({
        phases: [
          { phaseId: 'submission', proposalTemplate: submissionTemplate },
          { phaseId: 'develop', formSchemas: twoProposalForms },
          { phaseId: 'review' },
        ],
        phaseId: 'review',
      }),
    ).rejects.toThrow(ConflictError);
  });
});
