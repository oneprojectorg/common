import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { decisionProcesses } from '@op/db/schema';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { ConflictError, NotFoundError, ValidationError } from '../../utils';
import {
  resolveEffectiveProposalFormSchema,
  resolveProposalFormSchema,
} from './resolveProposalFormSchema';
import type { PhaseInstanceData } from './schemas/instanceData';
import type { FormJsonSchema } from './types';

const formSchema = {
  fields: [{ id: 'title', type: 'text', label: 'Title' }],
};

describe.concurrent('resolveProposalFormSchema', () => {
  it('keeps the instance and its snapshot when the template is deleted', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { process, instance } = await testData.createDecisionSetup({
      instanceCount: 1,
      proposalTemplate: formSchema,
    });

    await db
      .delete(decisionProcesses)
      .where(eq(decisionProcesses.id, process.id));

    const orphan = await db.query.processInstances.findFirst({
      where: { id: instance.instance.id },
    });
    expect(orphan).toBeDefined();
    expect(orphan?.processId).toBeNull();
    expect(orphan?.instanceData).toMatchObject({
      proposalTemplate: formSchema,
    });

    await expect(
      resolveProposalFormSchema(instance.instance.instanceData, null, null),
    ).resolves.toEqual(formSchema);
  });

  it('has no template-level fallback without a template', async () => {
    await expect(resolveProposalFormSchema({}, null, null)).resolves.toBeNull();
  });
});

describe.concurrent('resolveEffectiveProposalFormSchema', () => {
  const template = (title: string): FormJsonSchema => ({
    type: 'object',
    properties: { title: { type: 'string', title } },
  });
  const instanceFormSchema = template('Instance');
  const submissionTemplate = template('Submission');

  const resolve = ({
    phases,
    phaseId,
  }: {
    phases: PhaseInstanceData[];
    phaseId: string;
  }) =>
    resolveEffectiveProposalFormSchema({
      instance: {
        instanceData: { proposalTemplate: instanceFormSchema },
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
      schema: instanceFormSchema,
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
            formSchemas: [
              {
                type: 'proposal',
                formSchemaId: randomUUID(),
                schema: template('Unread'),
              },
            ],
          },
        ],
        phaseId: 'review',
      }),
    ).resolves.toEqual({
      formSchemaId: null,
      formSchemaName: null,
      schema: instanceFormSchema,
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
      schema: instanceFormSchema,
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
            formSchemas: [
              {
                type: 'proposal',
                formSchemaId: form.id,
                schema: linkedTemplate,
              },
            ],
          },
          { phaseId: 'review' },
        ],
        phaseId: 'review',
      }),
    ).resolves.toEqual({
      formSchemaId: form.id,
      formSchemaName: 'Develop form',
      schema: linkedTemplate,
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
            formSchemas: [
              {
                type: 'proposal',
                formSchemaId: form.id,
                schema: linkedTemplate,
              },
            ],
          },
          storedNearerPhase,
          { phaseId: 'review' },
        ],
        phaseId: 'review',
      }),
    ).resolves.toEqual({
      formSchemaId: form.id,
      formSchemaName: 'Submission form',
      schema: linkedTemplate,
    });
  });

  it('throws a conflict when the phase it picks has two proposal forms', async () => {
    const twoProposalForms: PhaseInstanceData['formSchemas'] = [
      {
        type: 'proposal',
        formSchemaId: randomUUID(),
        schema: template('Unread'),
      },
      {
        type: 'proposal',
        formSchemaId: randomUUID(),
        schema: template('Unread'),
      },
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

  it('throws when the proposal form the phase points at outside its list does not parse', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instance } = await testData.createDecisionSetup({
      instanceCount: 1,
    });
    const form = await testData.createFormSchema({
      processInstanceId: instance.instance.id,
      name: 'Malformed form',
      schema: { type: 'object', properties: 'not an object' },
    });

    await expect(
      resolve({
        phases: [
          { phaseId: 'submission', unlistedProposalFormSchemaIds: [form.id] },
          { phaseId: 'review' },
        ],
        phaseId: 'review',
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('throws when the pointer of a blob phase names no form', async () => {
    await expect(
      resolve({
        phases: [
          {
            phaseId: 'submission',
            unlistedProposalFormSchemaIds: [randomUUID()],
          },
        ],
        phaseId: 'submission',
      }),
    ).rejects.toThrow(NotFoundError);
  });
});
